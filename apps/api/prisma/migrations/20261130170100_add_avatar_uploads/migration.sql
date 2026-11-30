-- Profile-photo uploads get a row like every other stored file, so an uploaded but never
-- confirmed photo is swept and an account's photos are queued for deletion with it.

-- CreateTable
CREATE TABLE "avatar_uploads" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "confirmed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "avatar_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "avatar_uploads_key_key" ON "avatar_uploads"("key");

-- CreateIndex
CREATE INDEX "avatar_uploads_user_id_idx" ON "avatar_uploads"("user_id");

-- CreateIndex
CREATE INDEX "avatar_uploads_confirmed_at_created_at_idx" ON "avatar_uploads"("confirmed_at", "created_at");

-- AddForeignKey
ALTER TABLE "avatar_uploads" ADD CONSTRAINT "avatar_uploads_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Whatever deletes a row (a new slot, a failed check, a new photo, the account), its key is queued.
CREATE TRIGGER "avatar_uploads_queue_orphan" AFTER DELETE ON "avatar_uploads"
  FOR EACH ROW EXECUTE FUNCTION "queue_storage_orphan"();

-- Photos confirmed before this migration.
INSERT INTO "avatar_uploads" ("id", "user_id", "key", "confirmed_at")
  SELECT gen_random_uuid(), "id", "avatar_key", CURRENT_TIMESTAMP FROM "users" WHERE "avatar_key" IS NOT NULL;
