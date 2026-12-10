import { type Operation, outboxFor } from "@/lib/offline/outbox";
import { same } from "@/lib/offline/resolve-change";
import { queueingAs, refreshCounts } from "@/lib/offline/save";
import { queryClient } from "@/lib/query-client";

/**
 * What the person can do with a change that failed or conflicts (offline.md §8). Each one leaves
 * the change waiting again (and sends it now) or drops it; nothing is sent over the server's
 * changes unless they chose to.
 */

async function queue() {
  const userId = queueingAs();
  if (!userId) throw new Error("Sign in again to change what's waiting.");
  return outboxFor(userId);
}

/** Waiting again, now: the engine loads apart, so it's asked for once it has. */
async function requeue(op: Operation, changes: Partial<Operation>) {
  await (
    await queue()
  ).update(op.opId, {
    ...changes,
    status: "pending",
    nextAttemptAt: 0,
    lastError: undefined,
    server: undefined,
    conflictFields: undefined,
    blockedBy: undefined,
    rebased: false,
  });
  await refreshCounts();
  void import("@/lib/offline/sync-engine").then(({ syncSoon }) => syncSoon({ force: true }));
}

const pick = (record: Record<string, unknown>, fields: string[]) =>
  Object.fromEntries(fields.map((field) => [field, record[field]]));

/** The changes that go with it if it's discarded (they need it). */
export async function dependentsOf(op: Operation): Promise<Operation[]> {
  return (await queue()).dependents(op.opId);
}

/** Sends it again as it is: after a server error, or an old create the person still wants. */
export function retry(op: Operation) {
  return requeue(op, op.kind === "create" ? { confirmed: true } : {});
}

/** Puts the person's corrections into a refused change and sends it again. */
export function fix(op: Operation, values: Record<string, string>) {
  const body = { ...op.body };
  for (const [field, value] of Object.entries(values)) {
    // As the form sent it: a number stays a number (the server says if it still isn't right).
    const number = Number(value.trim());
    body[field] =
      typeof op.body?.[field] === "number" && value.trim() && Number.isFinite(number)
        ? number
        : value;
  }
  return requeue(op, { body });
}

/**
 * Keeps this device's version of a conflict: sent again on the server's version, with only the
 * fields this device changed, so the server's other changes stay. A delete is sent again as is.
 */
export async function keepMine(op: Operation) {
  const server = op.server;
  if (!server) throw new Error("Only a change the server still has can be kept.");
  const updatedAt = String(server.updatedAt);
  const base = op.base?.fields ?? {};
  if (op.kind === "delete") {
    return requeue(op, { base: { updatedAt, fields: pick(server, Object.keys(base)) } });
  }
  const body = Object.fromEntries(
    Object.entries(op.body ?? {}).filter(([field, value]) => !same(value, base[field])),
  );
  if (!Object.keys(body).length) return discard(op);
  return requeue(op, { body, base: { updatedAt, fields: pick(server, Object.keys(body)) } });
}

/** Drops it, with the changes that need it. The pages then read the server's version. */
export async function discard(op: Operation) {
  await (await queue()).discard(op.opId);
  await refreshCounts();
  void queryClient.invalidateQueries();
}
