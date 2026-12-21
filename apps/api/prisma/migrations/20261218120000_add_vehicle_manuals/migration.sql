-- Owner's manuals the assistant answers from (docs/architecture/assistant.md): reference data, not
-- user records. The manual's text lives in the RAG service.
CREATE TABLE "vehicle_manuals" (
    "id" UUID NOT NULL,
    "make" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "year_from" SMALLINT,
    "year_to" SMALLINT,
    "title" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "document_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vehicle_manuals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_manuals_external_id_key" ON "vehicle_manuals"("external_id");

-- CreateIndex
CREATE INDEX "vehicle_manuals_make_idx" ON "vehicle_manuals"("make");
