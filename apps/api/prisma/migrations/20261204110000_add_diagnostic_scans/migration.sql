-- CreateEnum
CREATE TYPE "DiagnosticTransport" AS ENUM ('BLE', 'SERIAL');

-- CreateEnum
CREATE TYPE "DtcKind" AS ENUM ('STORED', 'PENDING', 'PERMANENT');

-- CreateTable
CREATE TABLE "diagnostic_scans" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "scanned_at" TIMESTAMPTZ(3) NOT NULL,
    "transport" "DiagnosticTransport" NOT NULL,
    "adapter_name" TEXT,
    "adapter_version" TEXT,
    "protocol" TEXT NOT NULL,
    "ecus" TEXT[],
    "supported_pids" INTEGER[],
    "steps" JSONB NOT NULL,
    "mil_on" BOOLEAN,
    "confirmed_count" INTEGER,
    "statuses" JSONB NOT NULL,
    "freeze_frame" JSONB,
    "counters" JSONB NOT NULL,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "diagnostic_scans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diagnostic_scan_codes" (
    "id" UUID NOT NULL,
    "scan_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" "DtcKind" NOT NULL,
    "ecu" TEXT NOT NULL,

    CONSTRAINT "diagnostic_scan_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "diagnostic_scans_user_id_vehicle_id_scanned_at_idx" ON "diagnostic_scans"("user_id", "vehicle_id", "scanned_at");

-- CreateIndex
CREATE UNIQUE INDEX "diagnostic_scan_codes_scan_id_code_kind_ecu_key" ON "diagnostic_scan_codes"("scan_id", "code", "kind", "ecu");

-- AddForeignKey
ALTER TABLE "diagnostic_scans" ADD CONSTRAINT "diagnostic_scans_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diagnostic_scans" ADD CONSTRAINT "diagnostic_scans_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "diagnostic_scan_codes" ADD CONSTRAINT "diagnostic_scan_codes_scan_id_fkey" FOREIGN KEY ("scan_id") REFERENCES "diagnostic_scans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
