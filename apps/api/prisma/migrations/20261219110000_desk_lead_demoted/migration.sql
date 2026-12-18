-- Demote a client from target outreach. Reversible from Pipeline/Approvals.
ALTER TABLE "desk_leads" ADD COLUMN "demoted" BOOLEAN NOT NULL DEFAULT false;
