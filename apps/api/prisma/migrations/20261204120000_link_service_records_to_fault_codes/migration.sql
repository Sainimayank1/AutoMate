-- AlterTable
ALTER TABLE "service_records" ADD COLUMN     "fault_codes" TEXT[] DEFAULT ARRAY[]::TEXT[];
