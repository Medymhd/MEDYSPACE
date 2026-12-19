-- Flag automated inbound mail (auto-acknowledgements, out-of-office, bounces,
-- bulk) so it is stored for transparency but excluded from human conversation
-- state, qualification memory and reply generation.
ALTER TABLE "desk_messages"
    ADD COLUMN "is_automated" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "automation_kind" TEXT,
    ADD COLUMN "automation_reason" TEXT;
