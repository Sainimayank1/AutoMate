-- Offline writes for budgets, recurring payments, loans and categories (docs/architecture/offline.md
-- §8): a deleted one keeps its id in sync_tombstones, so a create replayed from a device can't bring
-- it back. Same trigger as 20261210120000_add_sync_tombstones.
CREATE TRIGGER "expense_categories_sync_tombstone" AFTER DELETE ON "expense_categories"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "recurring_expenses_sync_tombstone" AFTER DELETE ON "recurring_expenses"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "expense_budgets_sync_tombstone" AFTER DELETE ON "expense_budgets"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();
CREATE TRIGGER "vehicle_loans_sync_tombstone" AFTER DELETE ON "vehicle_loans"
  FOR EACH ROW EXECUTE FUNCTION "record_sync_tombstone"();

-- A rate change has no user_id: it's the loan's. When the loan goes too (a cascade), the loan's
-- own tombstone answers any replay, so nothing is needed here.
CREATE FUNCTION "record_rate_change_tombstone"() RETURNS trigger AS $$
BEGIN
  INSERT INTO "sync_tombstones" ("user_id", "record_id", "entity")
  SELECT "user_id", OLD."id", TG_TABLE_NAME FROM "vehicle_loans" WHERE "id" = OLD."loan_id"
  ON CONFLICT DO NOTHING;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "loan_rate_changes_sync_tombstone" AFTER DELETE ON "loan_rate_changes"
  FOR EACH ROW EXECUTE FUNCTION "record_rate_change_tombstone"();
