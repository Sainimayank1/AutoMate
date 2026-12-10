import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { InternalAxiosRequestConfig } from "axios";
import { openDB } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppProviders } from "@/app/providers/app-providers";
import { WaitingToSync } from "@/components/common/waiting-to-sync";
import { RecordAttachments } from "@/features/attachments/components/record-attachments";
import { env } from "@/lib/env";
import { type Operation, outboxFor } from "@/lib/offline/outbox";
import { discard, fix, keepMine } from "@/lib/offline/queue-actions";
import { FILE_ON_DEVICE, queueUpload, saveCreate, saveEdit } from "@/lib/offline/save";
import { FILE_GONE_MESSAGE, syncNow } from "@/lib/offline/sync-engine";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";
import { useSyncStore } from "@/stores/sync-store";
import { fail, mockApi, type MockReply, ok, okPage, testSession, testUser } from "@/test/mock-api";

const STORAGE = "https://storage.example/slot";
const T1 = "2026-12-09T10:00:00.000Z";
const T2 = "2026-12-10T08:00:00.000Z";
const expenseId = "0190d4a2-0000-7000-8000-0000000000e1";
const expense = {
  id: expenseId,
  title: "FASTag top-up",
  amount: "500.00",
  notes: null,
  updatedAt: T1,
};
const editTarget = {
  entity: "expense",
  url: `/expenses/${expenseId}`,
  label: "FASTag top-up",
  id: expenseId,
};

type Routes = Record<string, (config: InternalAxiosRequestConfig) => MockReply>;
function api(routes: Routes) {
  return mockApi((config) => {
    const key = `${(config.method ?? "get").toUpperCase()} ${config.url}`;
    return routes[key]?.(config) ?? fail(404, "NOT_FOUND", "Not found");
  });
}
const sent = (calls: InternalAxiosRequestConfig[]) =>
  calls.map((call) => `${call.method?.toUpperCase()} ${call.url}`);
const bodyOf = (call: InternalAxiosRequestConfig | undefined) =>
  JSON.parse(String(call?.data)) as Record<string, unknown>;
const slot = (fileId: string) =>
  ok({ fileId, url: STORAGE, headers: { "Content-Type": "application/pdf" }, expiresAt: T2 }, 201);
/** A body as a form builds it (not a literal, which TypeScript checks against the bare shape). */
const values = <T extends object>(fields: T): T => fields;
const pdf = (name = "receipt.pdf") => new File(["%PDF-"], name, { type: "application/pdf" });

let userId: string;
const queue = () => outboxFor(userId);
let stored: unknown[];

/** A new "Keep me signed in" account with offline support on; storage takes every PUT. */
beforeEach(() => {
  env.VITE_OFFLINE = "true";
  userId = crypto.randomUUID();
  useSessionStore.getState().setSession({ ...testSession(), user: { ...testUser, id: userId } });
  useConnectivityStore.setState({ status: "online" });
  useSyncStore.setState({ paused: null, waiting: 0, failed: 0, conflict: 0, blocked: 0 });
  stored = [];
  // Storage answers PUTs; anything else (the connectivity probe) gets no answer.
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      if (url !== STORAGE || init?.method !== "PUT") {
        return Promise.reject(new TypeError("Failed to fetch"));
      }
      stored.push(init.body);
      return Promise.resolve({ ok: true, status: 200 } as Response);
    }),
  );
});

afterEach(() => {
  env.VITE_OFFLINE = undefined;
  vi.unstubAllGlobals();
});

describe("files kept on the device", () => {
  it("uploads a receipt in steps (slot, storage, confirm), then lets the file go", async () => {
    const ownerId = crypto.randomUUID();
    const op = await queueUpload({ kind: "attachment", owner: "expense", ownerId }, pdf());
    expect(await (await queue()).file(op!.opId)).toMatchObject({ name: "receipt.pdf", size: 5 });

    const calls = api({
      "POST /attachments/uploads": () => slot("f1"),
      "POST /attachments/uploads/f1/confirm": () => ok({ id: "f1" }),
    });
    await syncNow();
    expect(sent(calls)).toEqual([
      "POST /attachments/uploads",
      "POST /attachments/uploads/f1/confirm",
    ]);
    expect(bodyOf(calls[0])).toEqual({
      owner: "expense",
      ownerId,
      fileName: "receipt.pdf",
      contentType: "application/pdf",
      size: 5,
    });
    expect(stored).toHaveLength(1);
    expect(await (await queue()).all()).toEqual([]);
    expect(await (await queue()).file(op!.opId)).toBeUndefined();
  });

  it("once the bytes are in storage, only confirms again", async () => {
    await queueUpload({ kind: "attachment", owner: "expense", ownerId: expenseId }, pdf());
    let confirms = 0;
    const calls = api({
      "POST /attachments/uploads": () => slot("f1"),
      "POST /attachments/uploads/f1/confirm": () =>
        ++confirms === 1 ? "offline" : ok({ id: "f1" }),
    });
    await syncNow();
    const [waiting] = await (await queue()).all();
    expect(waiting).toMatchObject({ status: "retry-wait", upload: { fileId: "f1" } });

    await syncNow({ force: true });
    expect(sent(calls).filter((call) => call === "POST /attachments/uploads")).toHaveLength(1);
    expect(stored).toHaveLength(1);
    expect(await (await queue()).all()).toEqual([]);
  });

  it("adds a document's file after the document's own queued create, on the version it reads", async () => {
    const documentId = crypto.randomUUID();
    mockApi("offline");
    const create = await saveCreate(
      { entity: "document", url: "/documents", label: "RC" },
      values({ id: documentId, name: "RC", type: "RC", fileIds: [] }),
    );
    expect(create.queued).toBe(true);
    const upload = await queueUpload({ kind: "document", documentId }, pdf("rc.pdf"));
    expect(upload!.dependsOn).toHaveLength(1);

    const calls = api({
      "POST /documents": () => ok({ id: documentId }, 201),
      "POST /documents/uploads": () => slot("f2"),
      "POST /documents/uploads/f2/confirm": () => ok({ id: "f2" }),
      [`GET /documents/${documentId}`]: () => ok({ id: documentId, updatedAt: T2, files: [] }),
      [`PATCH /documents/${documentId}`]: () => ok({ id: documentId }),
    });
    await syncNow();
    expect(sent(calls)).toEqual([
      "POST /documents",
      "POST /documents/uploads",
      "POST /documents/uploads/f2/confirm",
      `GET /documents/${documentId}`,
      `PATCH /documents/${documentId}`,
    ]);
    expect(bodyOf(calls.at(-1))).toEqual({ fileIds: ["f2"] });
    expect(calls.at(-1)?.headers?.["If-Match"]).toBe(`"${T2}"`);
  });

  it("says so when the browser has let the file go", async () => {
    const op = await queueUpload(
      { kind: "attachment", owner: "expense", ownerId: expenseId },
      pdf(),
    );
    const db = await openDB(`automate-outbox:${userId}`);
    await db.delete("files", op!.opId);
    db.close();
    api({});
    await syncNow();
    const [failed] = await (await queue()).all();
    expect(failed).toMatchObject({ status: "failed", lastError: { message: FILE_GONE_MESSAGE } });
  });
});

/** An edit of the expense, queued offline, then refused because the server's changed. */
async function conflicting(server: Record<string, unknown> | null, fields = ["amount"]) {
  mockApi("offline");
  await saveEdit(editTarget, { title: "FASTag top-up", amount: "550" }, expense);
  const [op] = await (await queue()).all();
  await (
    await queue()
  ).update(op!.opId, { status: "conflict", server, conflictFields: server ? fields : [] });
  return (await (await queue()).all())[0]!;
}

describe("what the person can do with a change", () => {
  it("keeping mine sends only what this device changed, on the server's version", async () => {
    const op = await conflicting({
      ...expense,
      amount: "600.00",
      notes: "Paid twice",
      updatedAt: T2,
    });
    await keepMine(op);
    const calls = api({
      [`PATCH /expenses/${expenseId}`]: () => ok({ ...expense, amount: "550.00" }),
    });
    await syncNow({ force: true });
    // The title wasn't changed here, so the server's stays; so do its notes.
    expect(bodyOf(calls[0])).toEqual({ amount: "550" });
    expect(calls[0]?.headers?.["If-Match"]).toBe(`"${T2}"`);
    expect(await (await queue()).all()).toEqual([]);
  });

  it("a fix goes in as the form sent it, numbers as numbers", async () => {
    mockApi("offline");
    await saveCreate(
      { entity: "fuel-entry", url: "/vehicles/v1/fuel-entries", label: "Fill-up" },
      values({ odometerKm: 8000, quantity: "30" }),
    );
    const [op] = await (await queue()).all();
    const lastError = {
      status: 409,
      code: "CONFLICT",
      message: "Lower",
      fieldErrors: { odometerKm: "Lower" },
    };
    await (await queue()).update(op!.opId, { status: "failed", lastError });
    await fix({ ...op!, lastError } as Operation, { odometerKm: " 8960 " });
    const [fixed] = await (await queue()).all();
    expect(fixed).toMatchObject({ status: "pending", body: { odometerKm: 8960, quantity: "30" } });
    expect(fixed!.lastError).toBeUndefined();
  });

  it("discarding drops the changes that need it too", async () => {
    mockApi("offline");
    const vehicleId = crypto.randomUUID();
    await saveCreate({ entity: "vehicle", url: "/vehicles", label: "Victoris" }, { id: vehicleId });
    await saveCreate(
      {
        entity: "fuel-entry",
        url: `/vehicles/${vehicleId}/fuel-entries`,
        label: "Fill-up",
        refs: [vehicleId],
      },
      values({ quantity: "30" }),
    );
    await queueUpload({ kind: "attachment", owner: "expense", ownerId: vehicleId }, pdf());
    const [vehicle] = await (await queue()).all();
    await discard(vehicle!);
    expect(await (await queue()).all()).toEqual([]);
  });
});

describe("reviewing a change", () => {
  const renderList = () =>
    render(
      <AppProviders>
        <WaitingToSync entities={["expense", "vehicle", "fuel-entry"]} />
      </AppProviders>,
    );

  it("shows both values of a conflict side by side; keeping mine queues it again", async () => {
    await conflicting({ ...expense, amount: "600.00", updatedAt: T2 });
    renderList();
    const user = userEvent.setup();
    const list = within(await screen.findByRole("region", { name: "Waiting to sync" }));
    expect(list.getByText("Changed elsewhere")).toBeInTheDocument();
    await user.click(list.getByRole("button", { name: "Review" }));

    const dialog = within(await screen.findByRole("dialog", { name: "Changed on another device" }));
    expect(dialog.getByText("Amount")).toBeInTheDocument();
    expect(dialog.getByText("550")).toBeInTheDocument();
    expect(dialog.getByText("600.00")).toBeInTheDocument();
    api({});
    await user.click(dialog.getByRole("button", { name: "Keep mine" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const [op] = await (await queue()).all();
    expect(op).toMatchObject({ body: { amount: "550" }, base: { updatedAt: T2 } });
  });

  it("asks before discarding, naming what goes with it", async () => {
    mockApi("offline");
    const vehicleId = crypto.randomUUID();
    await saveCreate(
      { entity: "vehicle", url: "/vehicles", label: "Victoris · HR26EV4821" },
      { id: vehicleId },
    );
    await saveCreate(
      {
        entity: "fuel-entry",
        url: `/vehicles/${vehicleId}/fuel-entries`,
        label: "Fill-up · 10/12/2026",
        refs: [vehicleId],
      },
      values({ quantity: "30" }),
    );
    const [vehicle] = await (await queue()).all();
    await (
      await queue()
    ).update(vehicle!.opId, {
      status: "failed",
      lastError: {
        status: 409,
        code: "CONFLICT",
        message: "This plate is already in your garage.",
        fieldErrors: {},
      },
    });
    renderList();
    const user = userEvent.setup();
    const list = within(await screen.findByRole("region", { name: "Waiting to sync" }));
    await user.click(list.getByRole("button", { name: "Review" }));

    const dialog = within(await screen.findByRole("dialog", { name: "Couldn't sync" }));
    expect(dialog.getByText(/This plate is already in your garage/)).toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "Discard" }));
    const confirm = within(await screen.findByRole("dialog", { name: "Discard this change?" }));
    expect(confirm.getByText("Fill-up · 10/12/2026")).toBeInTheDocument();
    await user.click(confirm.getByRole("button", { name: "Discard 2 changes" }));
    await waitFor(async () => expect(await (await queue()).all()).toEqual([]));
  });
});

it("a receipt added with no answer waits on the device, under its record", async () => {
  api({
    "GET /attachments": () => okPage([]),
    "POST /attachments/uploads": () => "offline",
  });
  render(
    <AppProviders>
      <RecordAttachments owner="expense" ownerId={expenseId} title="Receipts" />
    </AppProviders>,
  );
  const user = userEvent.setup();
  await user.upload(await screen.findByLabelText("Upload receipts"), pdf());

  expect(await screen.findByText(FILE_ON_DEVICE)).toBeInTheDocument();
  const waiting = within(await screen.findByRole("region", { name: "Waiting to sync" }));
  expect(waiting.getByText("receipt.pdf")).toBeInTheDocument();
  expect(waiting.getByText("File to upload")).toBeInTheDocument();
  const [op] = await (await queue()).all();
  expect(op).toMatchObject({ kind: "upload", refs: [expenseId], upload: { kind: "attachment" } });
});
