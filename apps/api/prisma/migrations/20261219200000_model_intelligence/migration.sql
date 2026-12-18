-- Model Intelligence: provider discovery, endpoints, health, benchmark runs, rankings.
CREATE TABLE "ai_providers" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'candidate',
    "base_url" TEXT,
    "docs_url" TEXT,
    "discovery_method" TEXT NOT NULL DEFAULT 'openai_models',
    "requires_api_key" BOOLEAN NOT NULL DEFAULT true,
    "configured" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'candidate',
    "free_access_summary" TEXT,
    "last_discovered_at" TIMESTAMPTZ(6),
    "last_health_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "metadata_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "ai_providers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ai_providers_key_key" ON "ai_providers"("key");

CREATE TABLE "ai_model_endpoints" (
    "id" TEXT NOT NULL,
    "provider_key" TEXT NOT NULL,
    "model_id" TEXT NOT NULL,
    "canonical_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "family" TEXT,
    "open_weight" BOOLEAN,
    "context_window" INTEGER,
    "max_output_tokens" INTEGER,
    "input_modalities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "output_modalities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "capabilities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pricing_json" JSONB NOT NULL DEFAULT '{}',
    "free_access_type" TEXT NOT NULL DEFAULT 'unknown',
    "rate_limits_json" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'unverified',
    "verification_json" JSONB NOT NULL DEFAULT '{}',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "last_seen_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_verified_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "ai_model_endpoints_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ai_model_endpoints_provider_key_model_id_key" ON "ai_model_endpoints"("provider_key", "model_id");
CREATE INDEX "ai_model_endpoints_canonical_id_idx" ON "ai_model_endpoints"("canonical_id");
CREATE INDEX "ai_model_endpoints_free_access_type_idx" ON "ai_model_endpoints"("free_access_type");
CREATE INDEX "ai_model_endpoints_status_idx" ON "ai_model_endpoints"("status");

CREATE TABLE "ai_provider_health_checks" (
    "id" TEXT NOT NULL,
    "provider_key" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "latency_ms" INTEGER,
    "http_status" INTEGER,
    "model_count" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "checked_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "details_json" JSONB NOT NULL DEFAULT '{}',
    CONSTRAINT "ai_provider_health_checks_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ai_provider_health_checks_provider_key_checked_at_idx" ON "ai_provider_health_checks"("provider_key", "checked_at");

CREATE TABLE "model_benchmark_runs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "provider_key" TEXT NOT NULL,
    "model_id" TEXT NOT NULL,
    "suite_version" TEXT NOT NULL DEFAULT 'medyspace-ui-v1',
    "status" TEXT NOT NULL DEFAULT 'completed',
    "scores_json" JSONB NOT NULL DEFAULT '{}',
    "overall_score" DOUBLE PRECISION,
    "latency_ms" INTEGER,
    "critical_failure" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "metadata_json" JSONB NOT NULL DEFAULT '{}',
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),
    CONSTRAINT "model_benchmark_runs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "model_benchmark_runs_workspace_id_task_provider_key_model_id_idx" ON "model_benchmark_runs"("workspace_id", "task", "provider_key", "model_id");

CREATE TABLE "model_rankings" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "provider_key" TEXT NOT NULL,
    "model_id" TEXT NOT NULL,
    "rank" INTEGER NOT NULL,
    "overall_score" DOUBLE PRECISION NOT NULL,
    "confidence_low" DOUBLE PRECISION NOT NULL,
    "confidence_high" DOUBLE PRECISION NOT NULL,
    "provisional" BOOLEAN NOT NULL DEFAULT true,
    "eligible" BOOLEAN NOT NULL DEFAULT true,
    "sample_count" INTEGER NOT NULL DEFAULT 0,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "explanation_json" JSONB NOT NULL DEFAULT '{}',
    "computed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "model_rankings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "model_rankings_workspace_id_task_provider_key_model_id_key" ON "model_rankings"("workspace_id", "task", "provider_key", "model_id");
CREATE INDEX "model_rankings_workspace_id_task_rank_idx" ON "model_rankings"("workspace_id", "task", "rank");
