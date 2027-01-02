-- Loan prepayments (docs/architecture/expenses.md §6): the lender's prepayment rule, the planned
-- monthly extra and the lender's reported balances. Existing loans keep their
-- EMI and end sooner after a prepayment, as before.
-- CreateEnum
CREATE TYPE "PrepaymentEffect" AS ENUM ('REDUCE_TENURE', 'REDUCE_EMI');

-- AlterTable
ALTER TABLE "vehicle_loans" ADD COLUMN     "extra_from" DATE,
ADD COLUMN     "extra_monthly" DECIMAL(12,2),
ADD COLUMN     "prepayment_effect" "PrepaymentEffect" NOT NULL DEFAULT 'REDUCE_TENURE';

-- CreateTable
CREATE TABLE "loan_statements" (
    "id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "outstanding" DECIMAL(12,2) NOT NULL,
    "emi" DECIMAL(12,2),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "loan_statements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "loan_statements_loan_id_date_key" ON "loan_statements"("loan_id", "date");

-- AddForeignKey
ALTER TABLE "loan_statements" ADD CONSTRAINT "loan_statements_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "vehicle_loans"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A statement deleted on one device can't come back from another's queue (its loan has the user).
CREATE TRIGGER "loan_statements_sync_tombstone" AFTER DELETE ON "loan_statements"
  FOR EACH ROW EXECUTE FUNCTION "record_rate_change_tombstone"();
