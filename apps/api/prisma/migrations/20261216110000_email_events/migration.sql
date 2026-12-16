-- AlterTable
ALTER TABLE "desk_leads" ADD COLUMN     "email_status" TEXT;

-- AlterTable
ALTER TABLE "desk_messages" ADD COLUMN     "provider_message_id" TEXT;

-- AlterTable
ALTER TABLE "desk_drafts" ADD COLUMN     "delivery_status" TEXT,
ADD COLUMN     "provider_message_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "desk_messages_provider_message_id_key" ON "desk_messages"("provider_message_id");

-- CreateIndex
CREATE INDEX "desk_drafts_provider_message_id_idx" ON "desk_drafts"("provider_message_id");
