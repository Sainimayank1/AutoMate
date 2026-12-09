-- CreateEnum
CREATE TYPE "StationSource" AS ENUM ('OSM', 'USER');

-- AlterTable
ALTER TABLE "fuel_entries" ADD COLUMN     "location_accuracy_m" INTEGER,
ADD COLUMN     "location_captured_at" TIMESTAMPTZ(3),
ADD COLUMN     "station_id" UUID;

-- CreateTable
CREATE TABLE "fuel_stations" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "source" "StationSource" NOT NULL,
    "source_id" TEXT,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "latitude" DECIMAL(9,6) NOT NULL,
    "longitude" DECIMAL(9,6) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "fuel_stations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "fuel_stations_user_id_source_source_id_key" ON "fuel_stations"("user_id", "source", "source_id");

-- CreateIndex
CREATE INDEX "fuel_entries_station_id_idx" ON "fuel_entries"("station_id");

-- AddForeignKey
ALTER TABLE "fuel_entries" ADD CONSTRAINT "fuel_entries_station_id_fkey" FOREIGN KEY ("station_id") REFERENCES "fuel_stations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fuel_stations" ADD CONSTRAINT "fuel_stations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A provider station always has its id; one the user named never does.
ALTER TABLE "fuel_stations" ADD CONSTRAINT "fuel_stations_source_id_check" CHECK (("source" = 'OSM') = ("source_id" IS NOT NULL));
