-- Deleted records of the tables the web can create offline (docs/architecture/offline.md §6). A
-- create replayed with a deleted record's id answers 410 instead of bringing it back. Kept 90 days
-- (StorageSweepService). Written only by the triggers below.
CREATE TABLE "sync_tombstones" (
    "user_id" UUID NOT NULL,
    "record_id" UUID NOT NULL,
    "entity" TEXT NOT NULL,
    "deleted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sync_tombstones_pkey" PRIMARY KEY ("user_id","record_id")
);

-- CreateIndex
CREATE INDEX "sync_tombstones_deleted_at_idx" ON "sync_tombstones"("deleted_at");

-- Row triggers also fire on cascades (a vehicle's records go with it). Nothing is kept for records
-- removed with their account: the account's row is already gone when its cascades run.
CREATE FUNCTION "record_sync_tombstone"() RETURNS trigger AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "users" WHERE "id" = OLD."user_id") THEN
    INSERT INTO "sync_tombstones" ("user_id", "record_id", "entity")
    VALUES (OLD."user_id", OLD."id", TG_TABLE_NAME)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "vehicles_sync_tombstone" AFTER DELETE ON "vehicles"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "fuel_entries_sync_tombstone" AFTER DELETE ON "fuel_entries"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "expenses_sync_tombstone" AFTER DELETE ON "expenses"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "service_records_sync_tombstone" AFTER DELETE ON "service_records"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "maintenance_schedules_sync_tombstone" AFTER DELETE ON "maintenance_schedules"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "vehicle_components_sync_tombstone" AFTER DELETE ON "vehicle_components"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "inspections_sync_tombstone" AFTER DELETE ON "inspections"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "service_providers_sync_tombstone" AFTER DELETE ON "service_providers"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "trips_sync_tombstone" AFTER DELETE ON "trips"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "trip_costs_sync_tombstone" AFTER DELETE ON "trip_costs"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "diagnostic_scans_sync_tombstone" AFTER DELETE ON "diagnostic_scans"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "reminders_sync_tombstone" AFTER DELETE ON "reminders"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "documents_sync_tombstone" AFTER DELETE ON "documents"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();

-- A deleted account takes the ids of what it deleted earlier with it.
CREATE FUNCTION "forget_sync_tombstones"() RETURNS trigger AS $$
BEGIN
  DELETE FROM "sync_tombstones" WHERE "user_id" = OLD."id";
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "users_forget_sync_tombstones" AFTER DELETE ON "users"
  FOR EACH ROW EXECUTE FUNCTION "forget_sync_tombstones"();
