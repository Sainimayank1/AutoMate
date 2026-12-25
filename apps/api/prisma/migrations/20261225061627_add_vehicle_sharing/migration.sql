-- CreateEnum
CREATE TYPE "MemberRole" AS ENUM ('CO_OWNER', 'ADMIN', 'DRIVER', 'VIEWER');

-- CreateEnum
CREATE TYPE "InvitationStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'REVOKED');

-- AlterTable
ALTER TABLE "diagnostic_scans" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "updated_by_id" UUID;

-- AlterTable
ALTER TABLE "documents" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "updated_by_id" UUID;

-- AlterTable
ALTER TABLE "expense_budgets" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "updated_by_id" UUID;

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "updated_by_id" UUID;

-- AlterTable
ALTER TABLE "fuel_entries" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "updated_by_id" UUID;

-- AlterTable
ALTER TABLE "inspections" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "updated_by_id" UUID;

-- AlterTable
ALTER TABLE "maintenance_schedules" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "updated_by_id" UUID;

-- AlterTable
ALTER TABLE "recurring_expenses" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "updated_by_id" UUID;

-- AlterTable
ALTER TABLE "service_records" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "updated_by_id" UUID;

-- AlterTable
ALTER TABLE "trip_costs" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "updated_by_id" UUID;

-- AlterTable
ALTER TABLE "trips" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "updated_by_id" UUID;

-- AlterTable
ALTER TABLE "vehicle_components" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "updated_by_id" UUID;

-- AlterTable
ALTER TABLE "vehicle_loans" ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "updated_by_id" UUID;

-- AlterTable
ALTER TABLE "vehicle_transfers" ADD COLUMN     "keep_access_as" "MemberRole",
ADD COLUMN     "keep_members" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "vehicle_members" (
    "vehicle_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "MemberRole" NOT NULL,
    "invited_by_id" UUID,
    "joined_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "vehicle_members_pkey" PRIMARY KEY ("vehicle_id","user_id")
);

-- CreateTable
CREATE TABLE "vehicle_invitations" (
    "id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "invited_by_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "role" "MemberRole" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "sent_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "decided_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicle_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_activity" (
    "id" UUID NOT NULL,
    "vehicle_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "record_id" UUID,
    "subject" TEXT,
    "amount" DECIMAL(12,2),
    "role" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicle_activity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vehicle_members_user_id_idx" ON "vehicle_members"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_invitations_token_hash_key" ON "vehicle_invitations"("token_hash");

-- CreateIndex
CREATE INDEX "vehicle_invitations_email_status_idx" ON "vehicle_invitations"("email", "status");

-- CreateIndex
CREATE INDEX "vehicle_invitations_vehicle_id_status_idx" ON "vehicle_invitations"("vehicle_id", "status");

-- CreateIndex
CREATE INDEX "vehicle_invitations_invited_by_id_created_at_idx" ON "vehicle_invitations"("invited_by_id", "created_at");

-- CreateIndex
CREATE INDEX "vehicle_activity_vehicle_id_created_at_idx" ON "vehicle_activity"("vehicle_id", "created_at");

-- AddForeignKey
ALTER TABLE "vehicle_members" ADD CONSTRAINT "vehicle_members_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_members" ADD CONSTRAINT "vehicle_members_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_invitations" ADD CONSTRAINT "vehicle_invitations_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_invitations" ADD CONSTRAINT "vehicle_invitations_invited_by_id_fkey" FOREIGN KEY ("invited_by_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_activity" ADD CONSTRAINT "vehicle_activity_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- One open invitation per vehicle and email (not expressible in the Prisma schema).
CREATE UNIQUE INDEX "vehicle_invitations_open_key" ON "vehicle_invitations"("vehicle_id", "email")
  WHERE "status" = 'PENDING';

-- Everything recorded so far was made by the account it belongs to. updated_at is left alone, so
-- offline copies' If-Match versions stay valid. Owners need no row: vehicles.user_id is the owner.
UPDATE "diagnostic_scans" SET "created_by_id" = "user_id";
UPDATE "documents" SET "created_by_id" = "user_id";
UPDATE "expense_budgets" SET "created_by_id" = "user_id";
UPDATE "expenses" SET "created_by_id" = "user_id";
UPDATE "fuel_entries" SET "created_by_id" = "user_id";
UPDATE "inspections" SET "created_by_id" = "user_id";
UPDATE "maintenance_schedules" SET "created_by_id" = "user_id";
UPDATE "recurring_expenses" SET "created_by_id" = "user_id";
UPDATE "service_records" SET "created_by_id" = "user_id";
UPDATE "trip_costs" SET "created_by_id" = "user_id";
UPDATE "trips" SET "created_by_id" = "user_id";
UPDATE "vehicle_components" SET "created_by_id" = "user_id";
UPDATE "vehicle_loans" SET "created_by_id" = "user_id";
