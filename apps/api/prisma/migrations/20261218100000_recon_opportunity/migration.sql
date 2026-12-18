-- Opportunity: the primary outreach ordering. Need comes first, with value
-- only as a small tie-breaker. Existing rows are backfilled via
-- POST /v1/recon/cards/recompute-opportunity (CRON_SECRET).

ALTER TABLE "recon_cards" ADD COLUMN "opportunity" INTEGER NOT NULL DEFAULT 0;

CREATE INDEX "recon_cards_workspace_id_opportunity_idx" ON "recon_cards"("workspace_id", "opportunity");
