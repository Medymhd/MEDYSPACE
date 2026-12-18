-- Contact route quality on Recon Cards.
ALTER TABLE "recon_cards" ADD COLUMN "contact_quality" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "recon_cards" ADD COLUMN "contact_label" TEXT;
CREATE INDEX "recon_cards_workspace_id_contact_quality_idx" ON "recon_cards"("workspace_id", "contact_quality");

-- Workspace email suppression from delivery failures/complaints.
CREATE TABLE "email_suppressions" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "provider_message_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    CONSTRAINT "email_suppressions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "email_suppressions_workspace_id_email_key" ON "email_suppressions"("workspace_id", "email");
CREATE INDEX "email_suppressions_workspace_id_idx" ON "email_suppressions"("workspace_id");
