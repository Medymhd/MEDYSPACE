-- Distinguish first-touch drafts from due follow-ups and reply drafts in Desk.
ALTER TABLE "desk_drafts" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'new';
