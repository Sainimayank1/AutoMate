-- Accepting or declining a transfer needs a one-time code the sender gives the buyer: account
-- emails aren't verified, so holding the offered address alone must not be enough.
ALTER TABLE "vehicle_transfers" ADD COLUMN     "code_hash" TEXT;

-- Open offers made before codes existed can't be accepted any more: close them, so the sender
-- sees them cancelled and can offer again (and get a code).
UPDATE "vehicle_transfers" SET "status" = 'CANCELLED', "decided_at" = CURRENT_TIMESTAMP
  WHERE "status" = 'PENDING';
