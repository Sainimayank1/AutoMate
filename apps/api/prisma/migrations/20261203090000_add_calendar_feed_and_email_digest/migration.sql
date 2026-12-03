
-- CreateEnum
CREATE TYPE "EmailDigestStatus" AS ENUM ('SENDING', 'SENT', 'FAILED');

-- AlterTable
ALTER TABLE "user_preferences" ADD COLUMN     "calendar_feed_accessed_at" TIMESTAMPTZ(3),
ADD COLUMN     "calendar_feed_created_at" TIMESTAMPTZ(3),
ADD COLUMN     "calendar_feed_token_hash" TEXT,
ADD COLUMN     "notify_email" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "notify_email_since" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "emailed_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "email_digests" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "status" "EmailDigestStatus" NOT NULL DEFAULT 'SENDING',
    "unsubscribe_token_hash" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_digests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "email_digests_unsubscribe_token_hash_key" ON "email_digests"("unsubscribe_token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "email_digests_user_id_day_key" ON "email_digests"("user_id", "day");

-- CreateIndex
CREATE UNIQUE INDEX "user_preferences_calendar_feed_token_hash_key" ON "user_preferences"("calendar_feed_token_hash");

-- AddForeignKey
ALTER TABLE "email_digests" ADD CONSTRAINT "email_digests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
