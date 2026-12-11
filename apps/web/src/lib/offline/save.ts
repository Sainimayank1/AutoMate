import { OPERATION_HEADER } from "@automate/shared";
import { toast } from "sonner";

import { request } from "@/lib/api-client";
import { ApiError, isNoAnswer } from "@/lib/api-error";
import { offlineEnabled } from "@/lib/env";
import {
  type Change,
  type Operation,
  type Outbox,
  outboxFor,
  type UploadTarget,
} from "@/lib/offline/outbox";
import { queryClient } from "@/lib/query-client";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";
import { useSyncStore } from "@/stores/sync-store";
import { shrinkImage } from "@/utils/image";

/**
 * Saving a change that may wait on this device (docs/architecture/offline.md §7). Kept apart from
 * the sync engine, which loads on its own: pages need only this.
 */

/** Files waiting on this device, per account (offline-readiness-assessment.md §9.7). */
export const FILES_CAP_BYTES = 100 * 1024 * 1024;
/** Above this share of what the browser lets the site keep, the person is told. */
export const LOW_STORAGE = 0.8;

/**
 * The device couldn't keep a change (full, or storage refused): the form stays open with its
 * values. A 507, not "no answer", so nothing takes it for the server being away.
 */
function notKept(error: unknown): ApiError {
  const full = error instanceof DOMException && error.name === "QuotaExceededError";
  return new ApiError(
    full
      ? "This device is out of space, so this wasn't saved. Free some space, or try again once you're online."
      : "This device couldn't keep this, so it wasn't saved. Try again once you're online.",
    { status: 507, cause: error },
  );
}

let warned = false;

/** Once per page, after something's kept: the site is close to what the browser lets it keep. */
async function warnIfLow() {
  const estimate = await navigator.storage?.estimate?.().catch(() => null);
  if (warned || !estimate?.quota || (estimate.usage ?? 0) / estimate.quota < LOW_STORAGE) return;
  warned = true;
  toast.warning("This device is nearly out of space for AutoMate. Sync soon, or free some space.", {
    duration: 10_000,
  });
}

/** Query key of the queue as the "Waiting to sync" lists read it. */
export const OUTBOX_KEY = ["outbox"] as const;

/** The account whose changes may be queued: signed in, or carrying on offline; kept on this device. */
export function queueingAs(): string | null {
  const { status, session } = useSessionStore.getState();
  if (!offlineEnabled() || !session?.persistent) return null;
  return status === "authenticated" || status === "offline" ? session.user.id : null;
}

export type Saved<T> = { queued: false; data: T } | { queued: true; op: Operation | null };

/**
 * Online first (D2): sends the change now, and queues it only when the API doesn't answer, the
 * device is known to be offline, or an earlier change it follows is still queued. Errors the
 * server gives (field errors, duplicates) come straight back, as without offline support. A
 * change that can't be stored on the device (quota, blocked storage) rejects: never "saved".
 */
export async function requestOrQueue<T>(change: Change): Promise<Saved<T>> {
  const opId = crypto.randomUUID();
  const send = () =>
    request<T>({
      method: change.method,
      url: change.url,
      data: change.body,
      headers: { [OPERATION_HEADER]: opId },
    });
  const userId = queueingAs();
  const outbox = userId ? await outboxFor(userId).catch(() => null) : null;
  // Offline support off, not kept on this device, or no storage: online only, as before.
  if (!outbox) return { queued: false, data: await send() };

  const online =
    useConnectivityStore.getState().status === "online" &&
    useSessionStore.getState().status === "authenticated";
  const refs = new Set([change.entityId, ...(change.refs ?? [])]);
  const behind = (await outbox.all()).some((op) => refs.has(op.entityId));
  if (online && !behind) {
    try {
      return { queued: false, data: await send() };
    } catch (error) {
      if (!isNoAnswer(error)) throw error;
    }
  }
  const op = await outbox.add(change, opId).catch((error: unknown) => {
    throw notKept(error);
  });
  // Not sent now: the connection coming back, or the minute's check, sends it.
  await refreshCounts(outbox);
  void warnIfLow();
  return { queued: true, op };
}

/** Puts the account's queue counts in the sync store. */
export async function refreshCounts(outbox?: Outbox | null) {
  const userId = queueingAs();
  const box = outbox ?? (userId ? await outboxFor(userId).catch(() => null) : null);
  if (!box) {
    useSyncStore.setState({ waiting: 0, blocked: 0, failed: 0, conflict: 0 });
    return;
  }
  useSyncStore.setState(await box.counts().catch(() => ({})));
  // The "Waiting to sync" lists read the queue itself.
  void queryClient.invalidateQueries({ queryKey: OUTBOX_KEY });
}

/** Where a change goes and how the person sees it. */
export interface Target {
  /** "fuel-entry", "vehicle"…: matched by the "Waiting to sync" lists. */
  entity: string;
  url: string;
  /** "Fill-up · 07/12/2026". */
  label: string;
  /** Records it needs or belongs to (its vehicle, its trip). */
  refs?: string[];
  readUrl?: string;
  verb?: string;
  goneIsDone?: boolean;
}
type Versioned = { updatedAt: string };

const pick = (record: object, fields: readonly string[]) =>
  Object.fromEntries(fields.map((field) => [field, (record as Record<string, unknown>)[field]]));

/** A create, with the id made on this device that the server keeps. */
export function saveCreate<T>(target: Target, body: object & { id?: string }): Promise<Saved<T>> {
  const id = body.id ?? crypto.randomUUID();
  return requestOrQueue<T>({
    ...target,
    entityId: id,
    kind: "create",
    method: "POST",
    body: { ...body, id },
  });
}

/**
 * An edit. `seen` is the record as the page loaded it: replayed, the edit is refused if someone
 * changed the same fields since (412), never applied over them.
 */
export function saveEdit<T>(
  { id, ...target }: Target & { id: string },
  body: object,
  seen?: Versioned | null,
): Promise<Saved<T>> {
  const fields = body as Record<string, unknown>;
  return requestOrQueue<T>({
    ...target,
    entityId: id,
    kind: "update",
    method: "PATCH",
    body: fields,
    base: seen ? { updatedAt: seen.updatedAt, fields: pick(seen, Object.keys(fields)) } : undefined,
  });
}

/** A delete; replayed, it's refused if any of `fields` changed since `seen`. */
export function saveDelete(
  { id, ...target }: Target & { id: string },
  seen?: Versioned | null,
  fields: readonly string[] = [],
): Promise<Saved<void>> {
  return requestOrQueue<void>({
    ...target,
    entityId: id,
    kind: "delete",
    method: "DELETE",
    base: seen ? { updatedAt: seen.updatedAt, fields: pick(seen, fields) } : undefined,
  });
}

/** An action on a record (archive, snooze): no version; safe to send twice. */
export function saveAction<T>(
  { id, ...target }: Target & { id: string },
  body?: Record<string, unknown>,
): Promise<Saved<T>> {
  return requestOrQueue<T>({ ...target, entityId: id, kind: "action", method: "POST", body });
}

/**
 * The record as this device last saw it, from any cached query under `key` (one record, a list or
 * a page of one): its version goes with an edit or delete, so a replay can't overwrite a change
 * made elsewhere meanwhile. Undefined when it isn't cached: the change then goes without one.
 */
export function seenIn<T extends { id: string; updatedAt: string }>(
  key: readonly unknown[],
  id: string,
): T | undefined {
  for (const query of queryClient.getQueryCache().findAll({ queryKey: key })) {
    const data = query.state.data;
    const rows: unknown[] = Array.isArray(data)
      ? data
      : data && typeof data === "object" && "items" in data
        ? ((data as { items?: unknown[] }).items ?? [])
        : [data];
    const found = rows.find(
      (row): row is T => !!row && (row as T).id === id && typeof (row as T).updatedAt === "string",
    );
    if (found) return found;
  }
  return undefined;
}

/** The fields a delete checks: those the person can edit (the update schema's). */
export const editable = (schema: { shape?: object }) => Object.keys(schema.shape ?? {});

/** What a save hands back: the server's record, or null when it waits on this device. */
export const answer = <T>(saved: Saved<T>): T | null => (saved.queued ? null : saved.data);

export const SAVED_ON_DEVICE = "Saved on this device. It will sync when you're back online.";
export const DELETED_ON_DEVICE = "Deleted on this device. It will sync when you're back online.";
export const FILE_ON_DEVICE = "Saved on this device. It will upload when you're back online.";

/** After a save: when it waits on this device (null), says so and returns true. */
export function keptOnDevice(result: unknown, message = SAVED_ON_DEVICE): result is null {
  if (result !== null) return false;
  toast.success(message);
  return true;
}

/**
 * Keeps a file on the device to upload once the API answers (offline.md §8): after its record's
 * create when that's queued too. Only for an account whose changes can wait (`queueingAs`);
 * rejects when the browser won't store it.
 */
export async function queueUpload(target: UploadTarget, original: File) {
  const userId = queueingAs();
  if (!userId) throw new Error("Files can wait on this device only with “Keep me signed in”.");
  const outbox = await outboxFor(userId);
  const file = await shrinkImage(original);
  const waiting = (await outbox.all())
    .filter((op) => op.kind === "upload")
    .reduce((total, op) => total + Number((op.body as { size?: number }).size ?? 0), 0);
  if (waiting + file.size > FILES_CAP_BYTES) {
    throw new ApiError(
      "Files waiting on this device already take up to 100 MB. Add this one once they've uploaded.",
      { status: 507 },
    );
  }
  const announced = { fileName: file.name, contentType: file.type, size: file.size };
  const document = target.kind === "document";
  const op = await outbox
    .add(
      {
        entity: document ? "document-file" : "attachment",
        entityId: crypto.randomUUID(),
        kind: "upload",
        method: "POST",
        url: document ? "/documents/uploads" : "/attachments/uploads",
        body: document ? announced : { owner: target.owner, ownerId: target.ownerId, ...announced },
        refs: [document ? target.documentId : target.ownerId],
        label: file.name,
        upload: target,
      },
      undefined,
      { name: file.name, type: file.type, size: file.size, bytes: await file.arrayBuffer() },
    )
    .catch((error: unknown) => {
      throw notKept(error);
    });
  await refreshCounts(outbox);
  void warnIfLow();
  return op;
}
