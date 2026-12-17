-- CreateTable
CREATE TABLE "recon_cards" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "card_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category_group" TEXT,
    "area" TEXT,
    "status" TEXT NOT NULL DEFAULT 'screened',
    "summary" TEXT,
    "offer" TEXT,
    "channel" TEXT,
    "presence" INTEGER NOT NULL DEFAULT 0,
    "reach" INTEGER NOT NULL DEFAULT 0,
    "gap" INTEGER NOT NULL DEFAULT 0,
    "fit" INTEGER NOT NULL DEFAULT 0,
    "confidence" INTEGER NOT NULL DEFAULT 0,
    "card_json" JSONB NOT NULL,
    "observed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "recon_cards_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "recon_cards_workspace_id_card_id_key" ON "recon_cards"("workspace_id", "card_id");

-- CreateIndex
CREATE INDEX "recon_cards_workspace_id_fit_idx" ON "recon_cards"("workspace_id", "fit");

-- CreateIndex
CREATE INDEX "recon_cards_workspace_id_category_group_idx" ON "recon_cards"("workspace_id", "category_group");

-- CreateIndex
CREATE INDEX "recon_cards_workspace_id_updated_at_idx" ON "recon_cards"("workspace_id", "updated_at");
