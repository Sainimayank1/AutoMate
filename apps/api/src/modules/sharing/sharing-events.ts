import { randomUUID } from "node:crypto";

import type { Prisma } from "@/generated/prisma/client";

/** Inbox events about sharing start with this; they stay until dismissed (EVENT_PREFIXES). */
export const SHARING_EVENT_PREFIX = "share:";

export const nameOf = (vehicle: { make: string; model: string; variant?: string | null }) =>
  [vehicle.make, vehicle.model, vehicle.variant].filter(Boolean).join(" ");

/** Every membership, invitation and ownership change holds this, so none can overlap another. */
export async function lockVehicle(tx: Prisma.TransactionClient, vehicleId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM vehicles WHERE id = ${vehicleId}::uuid FOR UPDATE`;
}

/** One inbox entry each, in the change's own transaction: told once, and only if it happened. */
export async function tell(
  tx: Prisma.TransactionClient,
  userIds: string[],
  event: { kind: string; title: string; body: string; href: string; vehicleId: string | null },
): Promise<void> {
  const now = new Date();
  await tx.notification.createMany({
    data: [...new Set(userIds)].map((userId) => ({
      ...event,
      title: event.title.slice(0, 200),
      body: event.body.slice(0, 500),
      userId,
      dedupeKey: `${SHARING_EVENT_PREFIX}${event.kind}:${randomUUID()}`,
      category: "REMINDERS" as const,
      priority: "MEDIUM" as const,
      activeAt: now,
    })),
  });
}

/** What someone kept for themselves about a vehicle goes when they lose access to it. */
export async function forgetVehicle(
  tx: Prisma.TransactionClient,
  vehicleId: string,
  userIds: string[],
): Promise<void> {
  const where = { vehicleId, userId: { in: userIds } };
  await tx.notification.deleteMany({ where });
  await tx.reminder.deleteMany({ where });
  await tx.assistantQuestion.deleteMany({ where });
  await tx.userPreference.updateMany({
    where: { defaultVehicleId: vehicleId, userId: { in: userIds } },
    data: { defaultVehicleId: null },
  });
}
