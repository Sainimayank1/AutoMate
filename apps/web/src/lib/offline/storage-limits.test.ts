import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api-error";
import { env } from "@/lib/env";
import { outboxFor } from "@/lib/offline/outbox";
import { FILES_CAP_BYTES, queueUpload, saveCreate } from "@/lib/offline/save";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";
import { mockApi, testSession, testUser } from "@/test/mock-api";

/** A body as a form builds it (not a literal, which TypeScript checks against the bare shape). */
const values = <T extends object>(fields: T): T => fields;
const expense = () =>
  saveCreate(
    { entity: "expense", url: "/expenses", label: "Car wash" },
    values({ id: crypto.randomUUID(), amount: "250" }),
  );
const pdf = () => new File(["%PDF-"], "receipt.pdf", { type: "application/pdf" });

let userId: string;

/** A new "Keep me signed in" account with offline support on, and no answer from the API. */
beforeEach(() => {
  env.VITE_OFFLINE = "true";
  userId = crypto.randomUUID();
  useSessionStore.getState().setSession({ ...testSession(), user: { ...testUser, id: userId } });
  useConnectivityStore.setState({ status: "offline" });
  mockApi("offline");
});

afterEach(() => {
  env.VITE_OFFLINE = undefined;
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "storage");
});

describe("when the device runs out of room", () => {
  it("a change it can't keep isn't called saved: the form gets why, and nothing is queued", async () => {
    const full = () => {
      throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    };
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(full);
    vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(full);

    const saving = expense();
    await expect(saving).rejects.toBeInstanceOf(ApiError);
    await expect(saving).rejects.toMatchObject({
      status: 507,
      message: expect.stringMatching(/^This device is out of space, so this wasn't saved\./),
    });
    vi.restoreAllMocks();
    expect(await (await outboxFor(userId)).all()).toEqual([]);
  });

  it("files waiting on the device stop at 100 MB", async () => {
    await (
      await outboxFor(userId)
    ).add({
      entity: "attachment",
      entityId: crypto.randomUUID(),
      kind: "upload",
      method: "POST",
      url: "/attachments/uploads",
      body: { fileName: "video.mp4", contentType: "image/png", size: FILES_CAP_BYTES - 2 },
      label: "video.mp4",
    });
    await expect(
      queueUpload({ kind: "attachment", owner: "expense", ownerId: crypto.randomUUID() }, pdf()),
    ).rejects.toMatchObject({ status: 507, message: expect.stringMatching(/100 MB/) });
    expect(await (await outboxFor(userId)).all()).toHaveLength(1);
  });

  it("says once when the site nears what the browser lets it keep", async () => {
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: { estimate: () => Promise.resolve({ usage: 85, quota: 100 }) },
    });
    const warning = vi.spyOn(toast, "warning");
    await expense();
    await expense();
    await vi.waitFor(() => expect(warning).toHaveBeenCalledTimes(1));
    expect(warning.mock.calls[0]?.[0]).toMatch(/nearly out of space/);
  });
});

describe("when the queue can't be opened", () => {
  it("a queue from a newer build (after a rollback) is left as it is: saving is online only", async () => {
    // A later build upgraded this account's queue past what this one knows.
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open(`automate-outbox:${userId}`, 999);
      open.onupgradeneeded = () => open.result.createObjectStore("operations");
      open.onsuccess = () => {
        open.result.close();
        resolve();
      };
      open.onerror = () => reject(open.error);
    });

    await expect(outboxFor(userId)).rejects.toThrow();
    // No answer and nowhere to keep it: the form hears so, and nothing claims it was saved.
    await expect(expense()).rejects.toMatchObject({ status: null });
    const kept = await new Promise<number>((resolve) => {
      const open = indexedDB.open(`automate-outbox:${userId}`);
      open.onsuccess = () => {
        resolve(open.result.version);
        open.result.close();
      };
    });
    expect(kept).toBe(999);
  });
});
