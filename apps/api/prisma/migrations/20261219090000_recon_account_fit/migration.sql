-- Public-proxy account fit / target tier for mid-market and high-ticket targeting.
ALTER TABLE "recon_cards" ADD COLUMN "account_fit" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "recon_cards" ADD COLUMN "account_tier" TEXT;

CREATE INDEX "recon_cards_workspace_id_account_fit_idx" ON "recon_cards"("workspace_id", "account_fit");
CREATE INDEX "recon_cards_workspace_id_account_tier_idx" ON "recon_cards"("workspace_id", "account_tier");
