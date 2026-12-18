-- Autopilot pause/escalation on leads.
ALTER TABLE "desk_leads" ADD COLUMN "escalated" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "desk_leads" ADD COLUMN "escalation_reason" TEXT;

-- Audit flag for messages sent by the workspace autopilot policy.
ALTER TABLE "desk_drafts" ADD COLUMN "auto_sent" BOOLEAN NOT NULL DEFAULT false;

-- Workspace autopilot policy (manual by default; nothing auto-sends until set).
CREATE TABLE "desk_autopilot_policies" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'manual',
    "daily_outreach_cap" INTEGER NOT NULL DEFAULT 10,
    "daily_followup_cap" INTEGER NOT NULL DEFAULT 5,
    "daily_reply_cap" INTEGER NOT NULL DEFAULT 20,
    "canary_outreach_cap" INTEGER NOT NULL DEFAULT 3,
    "canary_followup_cap" INTEGER NOT NULL DEFAULT 2,
    "canary_reply_cap" INTEGER NOT NULL DEFAULT 5,
    "min_opportunity" INTEGER NOT NULL DEFAULT 85,
    "min_confidence" INTEGER NOT NULL DEFAULT 50,
    "min_contact_quality" INTEGER NOT NULL DEFAULT 55,
    "allowed_tiers" TEXT[] DEFAULT ARRAY['core', 'high_ticket_local']::TEXT[],
    "allowed_countries" TEXT[] DEFAULT ARRAY['KE']::TEXT[],
    "auto_follow_ups" BOOLEAN NOT NULL DEFAULT true,
    "quiet_start_hour" INTEGER NOT NULL DEFAULT 21,
    "quiet_end_hour" INTEGER NOT NULL DEFAULT 7,
    "timezone_offset_minutes" INTEGER NOT NULL DEFAULT 180,
    "weekdays_only" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "desk_autopilot_policies_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "desk_autopilot_policies_workspace_id_key" ON "desk_autopilot_policies"("workspace_id");
