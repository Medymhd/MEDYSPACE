-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- pgvector is required before the vector(256) columns below.
CREATE EXTENSION IF NOT EXISTS vector;

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "display_name" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspaces" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "plan" TEXT NOT NULL DEFAULT 'free',
    "policy_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspaces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workspace_members" (
    "workspace_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,

    CONSTRAINT "workspace_members_pkey" PRIMARY KEY ("workspace_id","user_id")
);

-- CreateTable
CREATE TABLE "provider_connections" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "auth_mode" TEXT NOT NULL,
    "secret_ref" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "capabilities" JSONB NOT NULL DEFAULT '[]',
    "metadata_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "provider_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "model_profiles" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "task_class" TEXT NOT NULL,
    "primary_model" JSONB NOT NULL,
    "fallback_models" JSONB NOT NULL DEFAULT '[]',
    "constraints_json" JSONB NOT NULL DEFAULT '{}',
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "model_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_records" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "session_id" TEXT,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "request_type" TEXT NOT NULL,
    "input_units" BIGINT,
    "output_units" BIGINT,
    "latency_ms" INTEGER,
    "estimated_cost_micros" BIGINT NOT NULL DEFAULT 0,
    "outcome" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interview_sessions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "owner_user_id" TEXT NOT NULL,
    "title" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "consent_status" TEXT NOT NULL DEFAULT 'pending',
    "retention_policy" TEXT NOT NULL DEFAULT 'retain_30d',
    "started_at" TIMESTAMPTZ,
    "ended_at" TIMESTAMPTZ,
    "metadata_json" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "interview_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transcript_segments" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "speaker_id" TEXT,
    "speaker" TEXT,
    "sequence_no" INTEGER NOT NULL,
    "started_at_ms" BIGINT NOT NULL,
    "ended_at_ms" BIGINT NOT NULL,
    "text" TEXT NOT NULL,
    "confidence" DOUBLE PRECISION,
    "is_final" BOOLEAN NOT NULL,
    "source" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transcript_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_insights" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "source_segment_ids" TEXT[],
    "content_json" JSONB NOT NULL,
    "model_trace_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_insights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artifacts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "session_id" TEXT,
    "kind" TEXT NOT NULL,
    "storage_key" TEXT NOT NULL,
    "content_type" TEXT,
    "size_bytes" BIGINT,
    "encryption_key_ref" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artifacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vertical_installations" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "vertical_id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "config_json" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "vertical_installations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_runs" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "vertical_id" TEXT NOT NULL,
    "agent_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "input_json" JSONB NOT NULL,
    "output_json" JSONB,
    "model_trace_id" TEXT,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ,

    CONSTRAINT "agent_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "approval_requests" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "agent_run_id" TEXT NOT NULL,
    "action_type" TEXT NOT NULL,
    "payload_json" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "decided_by" TEXT,
    "decided_at" TIMESTAMPTZ,

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT,
    "actor_type" TEXT NOT NULL,
    "actor_id" TEXT,
    "event_type" TEXT NOT NULL,
    "resource_type" TEXT,
    "resource_id" TEXT,
    "metadata_json" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_tasks" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "title" TEXT NOT NULL,
    "instructions" TEXT NOT NULL DEFAULT '',
    "allowedDomains" JSONB NOT NULL DEFAULT '[]',
    "autoApprove" BOOLEAN NOT NULL DEFAULT false,
    "policy_version" TEXT NOT NULL DEFAULT 'v1',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "work_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_submissions" (
    "id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "review_state" TEXT NOT NULL DEFAULT 'unreviewed',
    "policy_version" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_submissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_annotations" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "task_id" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "label_data" JSONB NOT NULL DEFAULT '{}',
    "confidence" DOUBLE PRECISION,
    "origin" TEXT NOT NULL DEFAULT 'human',
    "status" TEXT NOT NULL DEFAULT 'pending_review',
    "reviewed_by" TEXT,
    "final_label" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_annotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_chunks" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "chunk_index" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "embedding" vector(256),
    "status" TEXT NOT NULL DEFAULT 'pending',
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profile_personas" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "personaJson" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "profile_personas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "session_contexts" (
    "id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "session_contexts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "research_chats" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_chats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "research_messages" (
    "id" TEXT NOT NULL,
    "chat_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "provider_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "research_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "story_entries" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "session_id" TEXT,
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "score" DOUBLE PRECISION,
    "embedding" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "story_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "answer_cache_entries" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "tokens_json" JSONB NOT NULL,
    "embedding_json" JSONB NOT NULL,
    "framework_json" JSONB NOT NULL,
    "answer_text" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "length" TEXT NOT NULL,
    "prep_hash" TEXT NOT NULL,
    "hit_count" INTEGER NOT NULL DEFAULT 0,
    "source_session_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "answer_cache_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "desk_leads" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "business" TEXT NOT NULL,
    "category" TEXT,
    "area" TEXT,
    "source" TEXT,
    "stage" TEXT NOT NULL DEFAULT 'New',
    "contact_name" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "website" TEXT,
    "notes" TEXT,
    "owner_agent" TEXT,
    "opt_out" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "desk_leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "desk_threads" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "lead_id" TEXT,
    "channel" TEXT NOT NULL,
    "subject" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "last_activity_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "desk_threads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "desk_messages" (
    "id" TEXT NOT NULL,
    "thread_id" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "agent_id" TEXT,
    "sent_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "desk_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "desk_drafts" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "lead_id" TEXT,
    "thread_id" TEXT,
    "channel" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "agent_id" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "reviewed_by" TEXT,
    "reviewed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "desk_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "desk_campaigns" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'email',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "filters_json" JSONB NOT NULL DEFAULT '{}',
    "sequence_json" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "desk_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "workspace_members_user_id_idx" ON "workspace_members"("user_id");

-- CreateIndex
CREATE INDEX "provider_connections_workspace_id_created_at_idx" ON "provider_connections"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "model_profiles_workspace_id_idx" ON "model_profiles"("workspace_id");

-- CreateIndex
CREATE INDEX "usage_records_workspace_id_created_at_idx" ON "usage_records"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "interview_sessions_workspace_id_started_at_idx" ON "interview_sessions"("workspace_id", "started_at");

-- CreateIndex
CREATE INDEX "transcript_segments_session_id_sequence_no_idx" ON "transcript_segments"("session_id", "sequence_no");

-- CreateIndex
CREATE UNIQUE INDEX "transcript_segments_session_id_sequence_no_is_final_key" ON "transcript_segments"("session_id", "sequence_no", "is_final");

-- CreateIndex
CREATE INDEX "session_insights_session_id_created_at_idx" ON "session_insights"("session_id", "created_at");

-- CreateIndex
CREATE INDEX "artifacts_workspace_id_created_at_idx" ON "artifacts"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "vertical_installations_workspace_id_vertical_id_key" ON "vertical_installations"("workspace_id", "vertical_id");

-- CreateIndex
CREATE INDEX "agent_runs_status_started_at_idx" ON "agent_runs"("status", "started_at");

-- CreateIndex
CREATE INDEX "approval_requests_status_workspace_id_idx" ON "approval_requests"("status", "workspace_id");

-- CreateIndex
CREATE INDEX "audit_events_workspace_id_created_at_idx" ON "audit_events"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "work_tasks_workspace_id_created_at_idx" ON "work_tasks"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "work_submissions_task_id_idx" ON "work_submissions"("task_id");

-- CreateIndex
CREATE INDEX "work_annotations_task_id_idx" ON "work_annotations"("task_id");

-- CreateIndex
CREATE INDEX "work_annotations_workspace_id_idx" ON "work_annotations"("workspace_id");

-- CreateIndex
CREATE INDEX "session_chunks_session_id_chunk_index_idx" ON "session_chunks"("session_id", "chunk_index");

-- CreateIndex
CREATE UNIQUE INDEX "profile_personas_workspace_id_key" ON "profile_personas"("workspace_id");

-- CreateIndex
CREATE INDEX "session_contexts_session_id_kind_idx" ON "session_contexts"("session_id", "kind");

-- CreateIndex
CREATE INDEX "research_chats_workspace_id_created_at_idx" ON "research_chats"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "research_messages_chat_id_created_at_idx" ON "research_messages"("chat_id", "created_at");

-- CreateIndex
CREATE INDEX "story_entries_workspace_id_created_at_idx" ON "story_entries"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "answer_cache_entries_workspace_id_created_at_idx" ON "answer_cache_entries"("workspace_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "answer_cache_entries_workspace_id_key_hash_key" ON "answer_cache_entries"("workspace_id", "key_hash");

-- CreateIndex
CREATE INDEX "desk_leads_workspace_id_stage_idx" ON "desk_leads"("workspace_id", "stage");

-- CreateIndex
CREATE INDEX "desk_leads_workspace_id_created_at_idx" ON "desk_leads"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "desk_threads_workspace_id_last_activity_at_idx" ON "desk_threads"("workspace_id", "last_activity_at");

-- CreateIndex
CREATE INDEX "desk_threads_lead_id_idx" ON "desk_threads"("lead_id");

-- CreateIndex
CREATE INDEX "desk_messages_thread_id_sent_at_idx" ON "desk_messages"("thread_id", "sent_at");

-- CreateIndex
CREATE INDEX "desk_drafts_workspace_id_status_idx" ON "desk_drafts"("workspace_id", "status");

-- CreateIndex
CREATE INDEX "desk_drafts_workspace_id_created_at_idx" ON "desk_drafts"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "desk_campaigns_workspace_id_status_idx" ON "desk_campaigns"("workspace_id", "status");

-- AddForeignKey
ALTER TABLE "work_submissions" ADD CONSTRAINT "work_submissions_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "work_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "research_messages" ADD CONSTRAINT "research_messages_chat_id_fkey" FOREIGN KEY ("chat_id") REFERENCES "research_chats"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "desk_threads" ADD CONSTRAINT "desk_threads_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "desk_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "desk_messages" ADD CONSTRAINT "desk_messages_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "desk_threads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "desk_drafts" ADD CONSTRAINT "desk_drafts_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "desk_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

