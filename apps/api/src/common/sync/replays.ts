import { ErrorCode } from "@automate/shared";
import { GoneException } from "@nestjs/common";

import type { Prisma } from "@/generated/prisma/client";

export const RECORD_DELETED_MESSAGE = "This was deleted, so it wasn't saved again.";

/**
 * A create sent again with its client id (a lost answer retried, or an offline device replaying
 * its queue): the id of the record it already made, which `existing` looks up under the same user
 * and parent, or null to create it. One deleted since answers 410 instead: the delete triggers keep
 * its id in `sync_tombstones` for 90 days, so a replay never brings it back
 * (docs/architecture/api-conventions.md §8).
 */
export async function alreadyCreated(
  db: Pick<Prisma.TransactionClient, "syncTombstone">,
  userId: string,
  id: string | undefined,
  existing: (id: string) => Promise<{ id: string } | null>,
): Promise<string | null> {
  if (!id) return null;
  const found = await existing(id);
  if (found) return found.id;
  if (await db.syncTombstone.count({ where: { userId, recordId: id } })) {
    throw new GoneException({ code: ErrorCode.RECORD_DELETED, message: RECORD_DELETED_MESSAGE });
  }
  return null;
}
