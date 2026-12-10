import type { InternalAxiosRequestConfig } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-error";
import { env } from "@/lib/env";
import { type Change, outboxFor } from "@/lib/offline/outbox";
import { forgetQueries } from "@/lib/offline/query-cache";
import { requestOrQueue } from "@/lib/offline/save";
import { queryClient } from "@/lib/query-client";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";
import { useSyncStore } from "@/stores/sync-store";
import { fail, mockApi, type MockReply, ok, testSession, testUser } from "@/test/mock-api";

import {
  backoff,
  MAX_SERVER_ERRORS,
  outcomeOf,
  STALE_CREATE_MESSAGE,
  STALE_CREATE_MS,
  startSync,
  syncNow,
} from "./sync-engine";

const vehicleId = "0190d4a2-0000-7000-8000-0000000000a1";
const createVehicle: Change = {
  entity: "vehicle",
  entityId: vehicleId,
  kind: "create",
  method: "POST",
  url: "/vehicles",
  body: { id: vehicleId, make: "Maruti Suzuki", model: "Victoris" },
  label: "Maruti Suzuki Victoris",
};
const fill = (id = crypto.randomUUID(), vehicle = vehicleId): Change => ({
  entity: "fuel-entry",
  entityId: id,
  kind: "create",
  method: "POST",
  url: `/vehicles/${vehicle}/fuel-entries`,
  body: { id, quantity: "30" },
  refs: [vehicle],
  label: "Fill-up",
});
const expenseId = "0190d4a2-0000-7000-8000-0000000000e1";
const editExpense: Change = {
  entity: "expense",
  entityId: expenseId,
  kind: "update",
  method: "PATCH",
  url: `/expenses/${expenseId}`,
  body: { amount: "650" },
  base: { updatedAt: "2026-12-10T09:00:00.000Z", fields: { amount: "640" } },
  label: "Toll",
};

let userId: string;
const queue = () => outboxFor(userId);
const sent = (calls: InternalAxiosRequestConfig[]) =>
  calls.map((call) => `${call.method?.toUpperCase()} ${call.url}`);
const header = (call: InternalAxiosRequestConfig | undefined, name: string): unknown =>
  call?.headers?.[name];

/** Signs in a new "Keep me signed in" account (its own queue) with offline support on. */
beforeEach(() => {
  env.VITE_OFFLINE = "true";
  userId = crypto.randomUUID();
  useSessionStore.getState().setSession({ ...testSession(), user: { ...testUser, id: userId } });
  useConnectivityStore.setState({ status: "online" });
  useSyncStore.setState({ paused: null, waiting: 0, failed: 0, conflict: 0, blocked: 0 });
  // The connectivity probe uses fetch: it must never reach a real server from a test.
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
  );
});

afterEach(() => {
  env.VITE_OFFLINE = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Queues changes as if the API didn't answer when they were made. */
async function queued(...changes: Change[]) {
  mockApi("offline");
  for (const change of changes) await requestOrQueue(change);
  useConnectivityStore.setState({ status: "online" });
}

describe("saving a change (requestOrQueue)", () => {
  it("online, sends it now and queues nothing; the server's errors come straight back", async () => {
    const calls = mockApi(ok({ id: vehicleId }, 201));
    expect(await requestOrQueue(createVehicle)).toEqual({ queued: false, data: { id: vehicleId } });
    expect(header(calls[0], "x-automate-op")).toMatch(/^[\da-f-]{36}$/);

    mockApi(fail(409, "CONFLICT", "You already have a vehicle with this registration number"));
    await expect(requestOrQueue(createVehicle)).rejects.toMatchObject({ status: 409 });
    expect(await (await queue()).all()).toEqual([]);
  });

  it("without an answer, keeps it on the device; sent later with the same operation id", async () => {
    const offline = mockApi("offline");
    const result = await requestOrQueue(createVehicle);
    expect(result).toMatchObject({ queued: true, op: { status: "pending", attempts: 0 } });
    const opId = header(offline[0], "x-automate-op");
    expect(result.queued && result.op?.opId).toBe(opId);
    expect(useSyncStore.getState().waiting).toBe(1);

    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    useConnectivityStore.setState({ status: "online" });
    const calls = mockApi(ok({ id: vehicleId }, 201));
    await syncNow();
    expect(sent(calls)).toEqual(["POST /vehicles"]);
    expect(header(calls[0], "x-automate-op")).toBe(opId);
    expect(await (await queue()).all()).toEqual([]);
    expect(await (await queue()).recent()).toMatchObject([
      { opId, label: "Maruti Suzuki Victoris" },
    ]);
    expect(invalidate).toHaveBeenCalled();
    expect(useSyncStore.getState()).toMatchObject({ waiting: 0, syncing: false });
  });

  it("keeps what's queued when the session ends, which deletes the kept data", async () => {
    await queued(createVehicle);
    useSessionStore.getState().clearSession();
    await forgetQueries(queryClient);
    expect(await (await queue()).all()).toMatchObject([{ entityId: vehicleId, status: "pending" }]);
  });

  it("queues behind an earlier change it follows, even online, to keep the order", async () => {
    await queued(createVehicle);
    const calls = mockApi(ok({}, 201));
    expect(await requestOrQueue(fill())).toMatchObject({ queued: true });
    expect(calls).toHaveLength(0);
  });

  it("is a plain request when the session isn't kept on this device", async () => {
    useSessionStore.getState().setSession({ ...testSession(), persistent: false });
    mockApi("offline");
    await expect(requestOrQueue(createVehicle)).rejects.toMatchObject({ status: null });
  });
});

describe("sending the queue (syncNow)", () => {
  it("sends in the order recorded, with If-Match for edits", async () => {
    const firstFill = fill();
    await queued(createVehicle, firstFill, editExpense);
    const calls = mockApi(ok({}, 200));
    await syncNow();
    expect(sent(calls)).toEqual([
      "POST /vehicles",
      `POST /vehicles/${vehicleId}/fuel-entries`,
      `PATCH /expenses/${expenseId}`,
    ]);
    expect(header(calls[0], "If-Match")).toBeUndefined();
    expect(header(calls[2], "If-Match")).toBe('"2026-12-10T09:00:00.000Z"');
  });

  it("holds back only what needs a refused change; the rest carries on", async () => {
    const onIt = fill();
    await queued(createVehicle, onIt, editExpense);
    const calls = mockApi((config) =>
      config.url === "/vehicles"
        ? fail(409, "CONFLICT", "You already have a vehicle with this registration number", [
            { field: "registrationNumber", message: "Already in your garage" },
          ])
        : ok({}),
    );
    await syncNow();
    expect(sent(calls)).toEqual(["POST /vehicles", `PATCH /expenses/${expenseId}`]);
    expect(await (await queue()).all()).toMatchObject([
      {
        status: "failed",
        lastError: { status: 409, fieldErrors: { registrationNumber: "Already in your garage" } },
      },
      { entityId: onIt.entityId, status: "blocked", blockedBy: "Maruti Suzuki Victoris" },
    ]);
    expect(useSyncStore.getState()).toMatchObject({ waiting: 0, failed: 1, blocked: 1 });
  });

  it("stops at no answer, and waits out the backoff unless the connection is back", async () => {
    vi.spyOn(Math, "random").mockReturnValue(1);
    await queued(createVehicle, editExpense);
    const calls = mockApi("offline");
    await syncNow();
    expect(calls).toHaveLength(1);
    const [op] = await (await queue()).all();
    expect(op).toMatchObject({ status: "retry-wait", attempts: 1 });
    expect(op!.nextAttemptAt).toBeGreaterThan(Date.now() + 1000);

    useConnectivityStore.setState({ status: "online" });
    const later = mockApi(ok({}));
    await syncNow();
    expect(sent(later)).toEqual([`PATCH /expenses/${expenseId}`]);
    await syncNow({ force: true });
    expect(sent(later)).toEqual([`PATCH /expenses/${expenseId}`, "POST /vehicles"]);
    expect(await (await queue()).all()).toEqual([]);
  });

  it("holds a create older than 90 days for the person, and sends it once confirmed", async () => {
    await queued(createVehicle);
    const outbox = await queue();
    const [op] = await outbox.all();
    await outbox.update(op!.opId, { createdAt: Date.now() - STALE_CREATE_MS - 1 });
    const calls = mockApi(ok({}, 201));
    await syncNow();
    expect(calls).toHaveLength(0);
    expect(await outbox.all()).toMatchObject([
      { status: "failed", lastError: { message: STALE_CREATE_MESSAGE } },
    ]);

    await outbox.update(op!.opId, { status: "pending", confirmed: true });
    await syncNow();
    expect(sent(calls)).toEqual(["POST /vehicles"]);
  });

  it("pauses on 401 and 426, leaving the change as it was", async () => {
    await queued(createVehicle);
    mockApi(
      fail(426, "CLIENT_OUTDATED", "This version of AutoMate is out of date. Reload to update."),
    );
    await syncNow();
    expect(useSyncStore.getState().paused).toBe("update");
    expect(await (await queue()).all()).toMatchObject([{ status: "pending", attempts: 0 }]);
    const calls = mockApi(ok({}));
    await syncNow();
    expect(calls).toHaveLength(0);
  });

  it("counts a delete answered 404 as done, and a create of a deleted record as a conflict", async () => {
    const id = crypto.randomUUID();
    const gone: Change = {
      ...editExpense,
      entityId: id,
      kind: "delete",
      method: "DELETE",
      url: `/expenses/${id}`,
      body: undefined,
    };
    await queued(gone, createVehicle);
    mockApi((config) =>
      config.method === "delete"
        ? fail(404, "NOT_FOUND", "Expense not found")
        : fail(410, "RECORD_DELETED", "This was deleted, so it wasn't saved again."),
    );
    await syncNow();
    expect(await (await queue()).all()).toMatchObject([
      { entityId: vehicleId, status: "conflict", lastError: { code: "RECORD_DELETED" } },
    ]);
  });

  describe("a 412: the record changed on the server", () => {
    const changed = fail(
      412,
      "RECORD_CHANGED",
      "This was changed somewhere else since you opened it.",
    );
    const read =
      (record: Record<string, unknown>) =>
      (config: InternalAxiosRequestConfig): MockReply =>
        config.method === "get" ? ok(record) : changed;

    it("done already (the answer was lost): taken off the queue without sending again", async () => {
      await queued(editExpense);
      const calls = mockApi(read({ amount: "650.00", updatedAt: "2026-12-10T09:05:00.000Z" }));
      await syncNow();
      expect(sent(calls)).toEqual([`PATCH /expenses/${expenseId}`, `GET /expenses/${expenseId}`]);
      expect(await (await queue()).all()).toEqual([]);
    });

    it("a change elsewhere: sent again once, on the server's version", async () => {
      await queued(editExpense);
      let patches = 0;
      const calls = mockApi((config) => {
        if (config.method === "get")
          return ok({ amount: "640.00", title: "Toll", updatedAt: "2026-12-10T09:05:00.000Z" });
        return patches++ ? ok({}) : changed;
      });
      await syncNow();
      expect(header(calls.at(-1), "If-Match")).toBe('"2026-12-10T09:05:00.000Z"');
      expect(await (await queue()).all()).toEqual([]);
    });

    it("sent again, it carries only what this device changed, never the form's other fields", async () => {
      await queued({
        ...editExpense,
        body: { amount: "650", title: "Toll" },
        base: { ...editExpense.base!, fields: { amount: "640", title: "Toll" } },
      });
      let patches = 0;
      const calls = mockApi((config) => {
        if (config.method === "get")
          return ok({
            amount: "640.00",
            title: "Toll (Paytm)",
            updatedAt: "2026-12-10T09:05:00.000Z",
          });
        return patches++ ? ok({}) : changed;
      });
      await syncNow();
      expect(JSON.parse(String(calls.at(-1)!.data))).toEqual({ amount: "650" });
      expect(await (await queue()).all()).toEqual([]);
    });

    it("the same field changed to something else: a conflict, with the server's record", async () => {
      await queued(editExpense);
      const server = { amount: "700.00", updatedAt: "2026-12-10T09:05:00.000Z" };
      mockApi(read(server));
      await syncNow();
      expect(await (await queue()).all()).toMatchObject([
        { status: "conflict", conflictFields: ["amount"], server, lastError: { status: 412 } },
      ]);
    });
  });
});

describe("when it syncs (startSync)", () => {
  it("sends the queue once the API answers again, and again after signing back in", async () => {
    startSync();
    vi.spyOn(Math, "random").mockReturnValue(0);
    await queued(createVehicle);
    useConnectivityStore.setState({ status: "unreachable" });
    const calls = mockApi(ok({}, 201));
    useConnectivityStore.setState({ status: "online" });
    await vi.waitFor(async () => expect(await (await queue()).all()).toEqual([]));
    expect(sent(calls)).toEqual(["POST /vehicles"]);

    // Paused until signed in again: coming back online doesn't send it.
    useSyncStore.setState({ paused: "sign-in" });
    await queued(editExpense);
    const later = mockApi(ok({}));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(later).toHaveLength(0);
    const session = useSessionStore.getState().session!;
    useSessionStore.getState().clearSession();
    useSessionStore.getState().setSession(session);
    await vi.waitFor(async () => expect(await (await queue()).all()).toEqual([]));
    expect(sent(later)).toEqual([`PATCH /expenses/${expenseId}`]);
    expect(useSyncStore.getState().paused).toBeNull();
  });

  it("signing back in sends what was waiting out a backoff at once", async () => {
    startSync();
    await queued(editExpense);
    const [op] = await (await queue()).all();
    await (
      await queue()
    ).update(op!.opId, {
      status: "retry-wait",
      attempts: 6,
      nextAttemptAt: Date.now() + 5 * 60_000,
    });
    const calls = mockApi(ok({}));
    const session = useSessionStore.getState().session!;
    useSessionStore.getState().clearSession();
    useSessionStore.getState().setSession(session);
    await vi.waitFor(async () => expect(await (await queue()).all()).toEqual([]));
    expect(sent(calls)).toEqual([`PATCH /expenses/${expenseId}`]);
  });
});

describe("outcomeOf", () => {
  const error = (status: number | null, code: string | null = null) =>
    new ApiError("x", { status, code: code as never });
  const op = { kind: "update" as const, attempts: 1 };
  const max = () => 1;

  it("classifies every answer", () => {
    expect(outcomeOf(error(null), op, max)).toEqual({
      type: "retry",
      delayMs: 2000,
      offline: true,
    });
    expect(outcomeOf(error(503), op, max)).toMatchObject({ type: "retry", offline: true });
    expect(outcomeOf(error(500), op, max)).toEqual({
      type: "retry",
      delayMs: 2000,
      offline: false,
    });
    expect(outcomeOf(error(500), { ...op, attempts: MAX_SERVER_ERRORS }, max)).toEqual({
      type: "failed",
    });
    expect(outcomeOf(error(429), op, max)).toMatchObject({ type: "retry", offline: false });
    expect(outcomeOf(error(401), op)).toEqual({ type: "pause", reason: "sign-in" });
    expect(outcomeOf(error(426), op)).toEqual({ type: "pause", reason: "update" });
    expect(outcomeOf(error(412), op)).toEqual({ type: "check" });
    expect(outcomeOf(error(410), { ...op, kind: "create" })).toEqual({ type: "conflict" });
    expect(outcomeOf(error(404), { ...op, kind: "delete" })).toEqual({ type: "synced" });
    expect(outcomeOf(error(404), op)).toEqual({ type: "conflict" });
    expect(outcomeOf(error(404), { ...op, kind: "create" })).toEqual({ type: "failed" });
    // A notification already cleared: nothing's left to do.
    expect(outcomeOf(error(404), { ...op, goneIsDone: true })).toEqual({ type: "synced" });
    expect(outcomeOf(error(404), { ...op, kind: "action", goneIsDone: true })).toEqual({
      type: "synced",
    });
    for (const status of [400, 403, 409, 413])
      expect(outcomeOf(error(status), op)).toEqual({ type: "failed" });
  });

  it("backs off 2 s × 2ⁿ up to 5 minutes, with full jitter", () => {
    expect([1, 2, 3, 10].map((attempts) => backoff(attempts, max))).toEqual([
      2000, 4000, 8000, 300000,
    ]);
    expect(backoff(5, () => 0)).toBe(0);
  });
});
