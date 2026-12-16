-- AlterTable
ALTER TABLE "desk_leads" ADD COLUMN     "last_contact_at" TIMESTAMPTZ,
ADD COLUMN     "next_action_at" TIMESTAMPTZ,
ADD COLUMN     "qualification_json" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "score" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "desk_leads_workspace_id_next_action_at_idx" ON "desk_leads"("workspace_id", "next_action_at");
