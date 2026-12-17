-- AlterTable
ALTER TABLE "recon_cards" ADD COLUMN "value" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "recon_cards_workspace_id_priority_idx" ON "recon_cards"("workspace_id", "priority");
