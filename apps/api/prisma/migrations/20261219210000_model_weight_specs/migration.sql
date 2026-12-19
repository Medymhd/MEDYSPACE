-- Model weight specs crawled from official model cards and Hugging Face metadata.
ALTER TABLE "ai_model_endpoints"
    ADD COLUMN "parameters_total" DOUBLE PRECISION,
    ADD COLUMN "parameters_active" DOUBLE PRECISION,
    ADD COLUMN "architecture" TEXT,
    ADD COLUMN "license" TEXT,
    ADD COLUMN "weight_source_url" TEXT,
    ADD COLUMN "weight_spec_json" JSONB NOT NULL DEFAULT '{}';
