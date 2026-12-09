-- A station records a place the user filled up, so it goes with the last fill-up linked to it,
-- whatever unlinked or removed that: a correction, the fill-up, its vehicle or the account.
CREATE FUNCTION "drop_unlinked_fuel_station"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."station_id" IS NOT DISTINCT FROM OLD."station_id" THEN
    RETURN NULL;
  END IF;
  DELETE FROM "fuel_stations" s
  WHERE s."id" = OLD."station_id"
    AND NOT EXISTS (SELECT 1 FROM "fuel_entries" e WHERE e."station_id" = OLD."station_id");
  RETURN NULL;
END;
$$;

CREATE TRIGGER "fuel_entries_drop_unlinked_station"
  AFTER DELETE OR UPDATE OF "station_id" ON "fuel_entries"
  FOR EACH ROW WHEN (OLD."station_id" IS NOT NULL)
  EXECUTE FUNCTION "drop_unlinked_fuel_station"();

-- Stations already left without a fill-up.
DELETE FROM "fuel_stations" s
WHERE NOT EXISTS (SELECT 1 FROM "fuel_entries" e WHERE e."station_id" = s."id");
