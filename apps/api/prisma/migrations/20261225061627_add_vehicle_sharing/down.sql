-- Undoes 20261225061627_add_vehicle_sharing (Prisma has no down migrations; steps in
-- docs/architecture/vehicle-sharing.md §9). Memberships, invitations, the activity history and
-- authorship are lost; every vehicle and record stays with its owner.
BEGIN;
DROP TABLE "vehicle_activity", "vehicle_invitations", "vehicle_members";
ALTER TABLE "vehicle_transfers" DROP COLUMN "keep_access_as", DROP COLUMN "keep_members";
ALTER TABLE "diagnostic_scans" DROP COLUMN "created_by_id", DROP COLUMN "updated_by_id";
ALTER TABLE "documents" DROP COLUMN "created_by_id", DROP COLUMN "updated_by_id";
ALTER TABLE "expense_budgets" DROP COLUMN "created_by_id", DROP COLUMN "updated_by_id";
ALTER TABLE "expenses" DROP COLUMN "created_by_id", DROP COLUMN "updated_by_id";
ALTER TABLE "fuel_entries" DROP COLUMN "created_by_id", DROP COLUMN "updated_by_id";
ALTER TABLE "inspections" DROP COLUMN "created_by_id", DROP COLUMN "updated_by_id";
ALTER TABLE "maintenance_schedules" DROP COLUMN "created_by_id", DROP COLUMN "updated_by_id";
ALTER TABLE "recurring_expenses" DROP COLUMN "created_by_id", DROP COLUMN "updated_by_id";
ALTER TABLE "service_records" DROP COLUMN "created_by_id", DROP COLUMN "updated_by_id";
ALTER TABLE "trip_costs" DROP COLUMN "created_by_id", DROP COLUMN "updated_by_id";
ALTER TABLE "trips" DROP COLUMN "created_by_id", DROP COLUMN "updated_by_id";
ALTER TABLE "vehicle_components" DROP COLUMN "created_by_id", DROP COLUMN "updated_by_id";
ALTER TABLE "vehicle_loans" DROP COLUMN "created_by_id", DROP COLUMN "updated_by_id";
DROP TYPE "InvitationStatus";
DROP TYPE "MemberRole";
COMMIT;
