-- CreateEnum
CREATE TYPE "AuthCodePurpose" AS ENUM ('VERIFY_EMAIL', 'RESET_PASSWORD', 'CHANGE_EMAIL');

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "email_verified_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "sessions" ADD COLUMN     "previous_token_hash" TEXT;

-- CreateTable
CREATE TABLE "auth_codes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "purpose" "AuthCodePurpose" NOT NULL,
    "code_hash" TEXT NOT NULL,
    "email" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "auth_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "auth_codes_user_id_purpose_created_at_idx" ON "auth_codes"("user_id", "purpose", "created_at");

-- CreateIndex
CREATE INDEX "auth_codes_code_hash_idx" ON "auth_codes"("code_hash");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_previous_token_hash_key" ON "sessions"("previous_token_hash");

-- AddForeignKey
ALTER TABLE "auth_codes" ADD CONSTRAINT "auth_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Accounts made before verification existed keep signing in: their address counts as verified.
UPDATE "users" SET "email_verified_at" = "created_at";

ALTER TABLE "auth_codes" ADD CONSTRAINT "auth_codes_attempts_check" CHECK ("attempts" >= 0);
-- Only a CHANGE_EMAIL code carries the new address.
ALTER TABLE "auth_codes" ADD CONSTRAINT "auth_codes_email_check"
  CHECK (("purpose" = 'CHANGE_EMAIL') = ("email" IS NOT NULL));
