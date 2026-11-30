-- A push subscription belongs to the sign-in that turned push on, so ending that session
-- (logout, device sign-out, password change) ends the device's pushes.
-- Existing rows can't be tied to a session: they're dropped, and the browser re-registers its
-- subscription the next time Settings shows the push switch.
DELETE FROM "push_subscriptions";

-- AlterTable
ALTER TABLE "push_subscriptions" ADD COLUMN     "session_id" UUID NOT NULL;

-- CreateIndex
CREATE INDEX "push_subscriptions_session_id_idx" ON "push_subscriptions"("session_id");

-- AddForeignKey
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
