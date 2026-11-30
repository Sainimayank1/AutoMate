-- A vehicle's photo is an attachment owned by the vehicle (one; a new one replaces it).
ALTER TABLE "attachments" ADD COLUMN "vehicle_id" UUID;

-- CreateIndex
CREATE INDEX "attachments_vehicle_id_idx" ON "attachments"("vehicle_id");

-- AddForeignKey: the photo goes with the vehicle (the delete trigger queues its objects).
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Still exactly one owner per attachment, now including a vehicle.
ALTER TABLE "attachments" DROP CONSTRAINT "attachments_one_owner";
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_one_owner" CHECK (
  num_nonnulls("expense_id", "service_record_id", "component_id", "inspection_id", "vehicle_id") = 1
);
