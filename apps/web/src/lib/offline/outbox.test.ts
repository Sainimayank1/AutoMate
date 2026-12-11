import { openDB } from "idb";
import { describe, expect, it } from "vitest";

import { type Change, outboxFor } from "./outbox";

const vehicleId = "0190d4a2-0000-7000-8000-0000000000a1";
const fillId = "0190d4a2-0000-7000-8000-0000000000f1";

const createVehicle: Change = {
  entity: "vehicle",
  entityId: vehicleId,
  kind: "create",
  method: "POST",
  url: "/vehicles",
  body: { id: vehicleId, make: "Maruti Suzuki", model: "Victoris" },
  label: "Maruti Suzuki Victoris",
};
const createFill: Change = {
  entity: "fuel-entry",
  entityId: fillId,
  kind: "create",
  method: "POST",
  url: `/vehicles/${vehicleId}/fuel-entries`,
  body: { id: fillId, quantity: "30" },
  refs: [vehicleId],
  label: "Fill-up",
};
const edit = (body: Record<string, unknown>, fields: Record<string, unknown>): Change => ({
  entity: "vehicle",
  entityId: vehicleId,
  kind: "update",
  method: "PATCH",
  url: `/vehicles/${vehicleId}`,
  body,
  base: { updatedAt: "2026-12-10T09:00:00.000Z", fields },
  label: "Maruti Suzuki Victoris",
});
const remove: Change = {
  entity: "vehicle",
  entityId: vehicleId,
  kind: "delete",
  method: "DELETE",
  url: `/vehicles/${vehicleId}`,
  base: { updatedAt: "2026-12-10T09:30:00.000Z", fields: { colour: "Blue" } },
  label: "Maruti Suzuki Victoris",
};

/** A fresh account's queue: each test has its own database. */
const fresh = () => outboxFor(crypto.randomUUID());

describe("the outbox", () => {
  it("keeps a queue made before files could wait (version 1), and takes files after", async () => {
    const userId = crypto.randomUUID();
    const v1 = await openDB(`automate-outbox:${userId}`, 1, {
      upgrade(db) {
        db.createObjectStore("operations", { keyPath: "opId" }).createIndex("seq", "seq");
        db.createObjectStore("synced", { keyPath: "opId" }).createIndex("syncedAt", "syncedAt");
      },
    });
    await v1.put("operations", { ...createVehicle, opId: "op-1", seq: 1, dependsOn: [] });
    v1.close();

    const outbox = await outboxFor(userId);
    expect((await outbox.all()).map((op) => op.opId)).toEqual(["op-1"]);
    const bytes = new TextEncoder().encode("%PDF-").buffer;
    const upload = await outbox.add(
      { ...createFill, kind: "upload", entityId: crypto.randomUUID() },
      undefined,
      { name: "rc.pdf", type: "application/pdf", size: 5, bytes },
    );
    expect(await outbox.file(upload!.opId)).toMatchObject({ name: "rc.pdf", size: 5 });
  });

  it("keeps changes in order, with what each needs, across a reload", async () => {
    const outbox = await fresh();
    const vehicle = await outbox.add(createVehicle);
    const fill = await outbox.add(createFill);
    expect(fill).toMatchObject({ seq: 2, dependsOn: [vehicle!.opId], status: "pending" });

    // Read back the way a new page would, not through this page's connection.
    const db = await openDB(`automate-outbox:${outbox.userId}`);
    const stored = (await db.getAll("operations")) as { opId: string }[];
    db.close();
    expect(stored.map((op) => op.opId).sort()).toEqual([vehicle!.opId, fill!.opId].sort());
  });

  it("merges an edit into the unsent create, and edits into one edit keeping the first base", async () => {
    const outbox = await fresh();
    await outbox.add(createVehicle);
    await outbox.add(edit({ colour: "Blue" }, { colour: null }));
    expect(await outbox.all()).toMatchObject([
      { kind: "create", body: { id: vehicleId, make: "Maruti Suzuki", colour: "Blue" } },
    ]);

    const other = await fresh();
    await other.add(edit({ colour: "Blue" }, { colour: "Red" }));
    await other.add({
      ...edit({ colour: "Grey", variant: "ZXi" }, { colour: "Blue", variant: null }),
      base: { updatedAt: "2026-12-10T09:30:00.000Z", fields: { colour: "Blue", variant: null } },
    });
    expect(await other.all()).toMatchObject([
      {
        kind: "update",
        body: { colour: "Grey", variant: "ZXi" },
        base: { updatedAt: "2026-12-10T09:00:00.000Z", fields: { colour: "Red", variant: null } },
      },
    ]);
  });

  it("merges queued settings inside each group, so two switches in one group both go", async () => {
    const outbox = await fresh();
    const settings = (body: Record<string, unknown>): Change => ({
      entity: "preferences",
      entityId: "preferences",
      kind: "update",
      method: "PATCH",
      url: "/users/me/preferences",
      body,
      label: "Settings",
      mergeGroups: true,
    });
    await outbox.add(settings({ notifications: { fuel: false }, theme: "LIGHT" }));
    await outbox.add(settings({ notifications: { email: true }, quietHours: { start: "22:00" } }));
    await outbox.add(settings({ quietHours: null, theme: "DARK" }));
    expect(await outbox.all()).toMatchObject([
      { body: { notifications: { fuel: false, email: true }, quietHours: null, theme: "DARK" } },
    ]);
  });

  it("turns an edit followed by a delete into the delete, on the edit's base", async () => {
    const outbox = await fresh();
    await outbox.add(edit({ colour: "Blue" }, { colour: "Red" }));
    await outbox.add(remove);
    expect(await outbox.all()).toMatchObject([
      {
        kind: "delete",
        method: "DELETE",
        body: undefined,
        base: { updatedAt: "2026-12-10T09:00:00.000Z", fields: { colour: "Red" } },
      },
    ]);
  });

  it("drops an unsent create that's deleted, with everything queued on it", async () => {
    const outbox = await fresh();
    await outbox.add(createVehicle);
    await outbox.add(createFill);
    await outbox.add(edit({ colour: "Blue" }, {}));
    expect(await outbox.add(remove)).toBeNull();
    expect(await outbox.all()).toEqual([]);
  });

  it("never changes a change once sent: the server may already have it", async () => {
    const outbox = await fresh();
    const create = await outbox.add(createVehicle);
    await outbox.claim(create!.opId);
    await outbox.update(create!.opId, { status: "retry-wait" });
    await outbox.add(edit({ colour: "Blue" }, {}));
    await outbox.add(remove);
    expect((await outbox.all()).map((op) => op.kind)).toEqual(["create", "delete"]);
  });

  it("claims the change as stored now, and keeps the last 50 sent", async () => {
    const outbox = await fresh();
    const create = await outbox.add(createVehicle);
    await outbox.add(edit({ colour: "Blue" }, {}));
    expect(await outbox.claim(create!.opId)).toMatchObject({
      status: "syncing",
      attempts: 1,
      body: { colour: "Blue" },
    });

    for (let i = 0; i < 52; i++) {
      const op = await outbox.add({ ...createFill, entityId: crypto.randomUUID(), refs: [] });
      await outbox.synced(op!);
    }
    const recent = await outbox.recent();
    expect(recent).toHaveLength(50);
    expect(await outbox.counts()).toEqual({ waiting: 1, blocked: 0, failed: 0, conflict: 0 });
  });
});
