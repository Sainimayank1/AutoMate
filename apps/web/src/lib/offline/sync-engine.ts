import { OPERATION_HEADER, type UploadSlot } from "@automate/shared";
import { isAxiosError } from "axios";

import { apiClient, request } from "@/lib/api-client";
import { ApiError, isNoAnswer, normalizeApiError } from "@/lib/api-error";
import { offlineEnabled } from "@/lib/env";
import {
  type Operation,
  type Outbox,
  outboxFor,
  type Upload,
  watchOutbox,
} from "@/lib/offline/outbox";
import { changedFields, resolveChange } from "@/lib/offline/resolve-change";
import { queueingAs, refreshCounts } from "@/lib/offline/save";
import { queryClient } from "@/lib/query-client";
import { useConnectivityStore } from "@/stores/connectivity-store";
import { useSessionStore } from "@/stores/session-store";
import { useSyncStore } from "@/stores/sync-store";

/**
 * Sends the queued changes (outbox.ts) to the API, oldest first, one tab at a time
 * (docs/architecture/offline.md §7). A change that fails or conflicts holds back only the changes
 * that need it and later changes to the same record; the rest carry on.
 */

/** Other server errors are tried this many times before the change counts as failed. */
export const MAX_SERVER_ERRORS = 8;
const BACKOFF_BASE_MS = 2_000;
const BACKOFF_CAP_MS = 5 * 60_000;
const EVERY_MS = 60_000;
/** A connection coming back skips the backoff at most this often. */
const FORCE_EVERY_MS = 30_000;
/**
 * The server remembers deleted ids this long (sync_tombstones). An older create could bring back a
 * record deleted since, so it waits for the person instead.
 */
export const STALE_CREATE_MS = 90 * 24 * 60 * 60 * 1000;
export const STALE_CREATE_MESSAGE =
  "Saved on this device more than 90 days ago. Check it's still wanted before it syncs.";

/** What an answer means for the change that was sent. */
export type Outcome =
  | { type: "synced" }
  /** `offline`: no answer at all, so the rest of the queue waits too. */
  | { type: "retry"; delayMs: number; offline: boolean }
  | { type: "pause"; reason: "sign-in" | "update" }
  | { type: "failed" }
  | { type: "conflict" }
  /** 412: read the record and compare field by field. */
  | { type: "check" };

/** 2 s × 2ⁿ, at most 5 minutes, with full jitter so devices back online don't arrive together. */
export const backoff = (attempts: number, random = Math.random) =>
  Math.round(random() * Math.min(BACKOFF_CAP_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1)));

export function outcomeOf(
  error: ApiError,
  op: Pick<Operation, "kind" | "attempts" | "goneIsDone">,
  random = Math.random,
): Outcome {
  const { status } = error;
  if (isNoAnswer(error))
    return { type: "retry", delayMs: backoff(op.attempts, random), offline: true };
  if (status === 429) {
    const seconds = Number(retryAfter(error));
    const delayMs = seconds > 0 ? seconds * 1000 : backoff(op.attempts, random);
    return { type: "retry", delayMs, offline: false };
  }
  if (status === 401) return { type: "pause", reason: "sign-in" };
  if (status === 426) return { type: "pause", reason: "update" };
  if (status === 412) return { type: "check" };
  // Deleted on the server: a delete is done; an edit, or a create replayed after a delete, isn't.
  if (status === 410) return { type: "conflict" };
  if (status === 404) {
    if (op.kind === "delete" || op.goneIsDone) return { type: "synced" };
    return op.kind === "update" ? { type: "conflict" } : { type: "failed" };
  }
  if (status !== null && status >= 500 && op.attempts < MAX_SERVER_ERRORS) {
    return { type: "retry", delayMs: backoff(op.attempts, random), offline: false };
  }
  // 400, 403, 409, 413 and the rest: the server won't take it as it is.
  return { type: "failed" };
}

function retryAfter(error: ApiError): unknown {
  const { cause } = error;
  return isAxiosError(cause)
    ? (cause.response?.headers as Record<string, unknown>)["retry-after"]
    : null;
}

const lastError = (error: ApiError): Operation["lastError"] => ({
  status: error.status,
  code: error.code,
  message: error.message,
  fieldErrors: error.fieldErrors,
});

/** The account whose changes may be sent now: signed in with a token, kept on this device. */
function sendingAs(): string | null {
  const { status, session } = useSessionStore.getState();
  return offlineEnabled() && status === "authenticated" && session?.persistent
    ? session.user.id
    : null;
}

let running: Promise<void> | null = null;

/** Sends what's due now ("Sync now" too). `force` skips the backoff (the connection is back). */
export function syncNow({ force = false } = {}): Promise<void> {
  const userId = sendingAs();
  if (!userId || useSyncStore.getState().paused) return Promise.resolve();
  // Asked to skip the backoff during a run that doesn't: once more after it, skipping it.
  if (running && force) return running.then(() => syncNow({ force }));
  running ??= oneTab(`automate:sync:${userId}`, () => replay(userId, force)).finally(() => {
    running = null;
  });
  return running;
}

/** Tabs take turns: a tab whose turn it isn't leaves the queue to the one sending it. */
function oneTab(name: string, task: () => Promise<void>): Promise<void> {
  // shortcut: without Web Locks (Safari before 15.4) two tabs may send the same change at once;
  // the server keeps one (client ids, If-Match). Upgrade if those browsers matter.
  return typeof navigator !== "undefined" && navigator.locks
    ? navigator.locks.request(name, { ifAvailable: true }, (lock) => (lock ? task() : undefined))
    : task();
}

async function replay(userId: string, force: boolean) {
  const outbox = await outboxFor(userId).catch(() => null);
  if (!outbox) return;
  useSyncStore.setState({ syncing: true });
  let synced = 0;
  try {
    // Another pass while changes go through: changes queued meanwhile, by this tab or another.
    for (let first = true; ; first = false) {
      const result = await pass(outbox, force && first);
      synced += result.synced;
      if (result.stop || !result.synced) break;
    }
  } finally {
    useSyncStore.setState({ syncing: false, ...(synced && { lastSyncedAt: Date.now() }) });
    await refreshCounts(outbox);
    // The server's figures (odometer, totals, linked expenses) replace what was queued.
    if (synced) void queryClient.invalidateQueries();
  }
}

const needsPerson = (op: Operation) =>
  op.status === "failed" || op.status === "conflict" || op.status === "blocked";

async function pass(outbox: Outbox, force: boolean) {
  let synced = 0;
  /** Earlier changes still queued: a later one that needs one of them waits. */
  const before: Operation[] = [];
  for (const op of await outbox.all()) {
    if (op.status === "failed" || op.status === "conflict") {
      before.push(op);
      continue;
    }
    const blocker = before.find(
      (earlier) => op.dependsOn.includes(earlier.opId) || earlier.entityId === op.entityId,
    );
    if (blocker) {
      const status = needsPerson(blocker) ? "blocked" : op.status === "blocked" ? "pending" : null;
      if (status && status !== op.status) {
        await outbox.update(op.opId, {
          status,
          blockedBy: status === "blocked" ? blocker.label : undefined,
        });
      }
      before.push({ ...op, status: status ?? op.status });
      continue;
    }
    if (op.kind === "create" && !op.confirmed && Date.now() - op.createdAt > STALE_CREATE_MS) {
      const lastError = {
        status: null,
        code: null,
        message: STALE_CREATE_MESSAGE,
        fieldErrors: {},
      };
      await outbox.update(op.opId, { status: "failed", lastError });
      before.push({ ...op, status: "failed", lastError });
      continue;
    }
    if (op.status === "retry-wait" && op.nextAttemptAt > Date.now() && !force) {
      before.push(op);
      continue;
    }
    const result = await send(outbox, op.opId);
    if (result.synced) synced++;
    else if (result.op) before.push(result.op);
    if (result.stop) return { synced, stop: true };
  }
  return { synced, stop: false };
}

interface Sent {
  synced: boolean;
  /** The change as left in the queue, when it is. */
  op?: Operation;
  /** Stop the run: no connection, or paused. */
  stop?: boolean;
}

async function send(outbox: Outbox, opId: string): Promise<Sent> {
  const op = await outbox.claim(opId);
  if (!op) return { synced: false };
  if (op.upload) return sendUpload(outbox, op, op.upload);
  const version = op.kind !== "create" && op.base?.updatedAt;
  try {
    await apiClient.request({
      method: op.method,
      url: op.url,
      data: op.body,
      headers: { [OPERATION_HEADER]: op.opId, ...(version && { "If-Match": `"${version}"` }) },
    });
    await outbox.synced(op);
    return { synced: true };
  } catch (error) {
    const apiError = normalizeApiError(error);
    return settle(outbox, op, apiError, outcomeOf(apiError, op));
  }
}

async function settle(
  outbox: Outbox,
  op: Operation,
  error: ApiError,
  outcome: Outcome,
): Promise<Sent> {
  const keep = async (changes: Partial<Operation>, stop = false): Promise<Sent> => {
    await outbox.update(op.opId, changes);
    return { synced: false, op: { ...op, ...changes }, stop };
  };
  switch (outcome.type) {
    case "synced":
      await outbox.synced(op);
      return { synced: true };
    case "retry":
      return keep(
        {
          status: "retry-wait",
          nextAttemptAt: Date.now() + outcome.delayMs,
          lastError: lastError(error),
        },
        outcome.offline,
      );
    case "pause":
      useSyncStore.setState({ paused: outcome.reason });
      // Refused before it was read: as if never sent.
      return keep({ status: "pending", attempts: op.attempts - 1 }, true);
    case "failed":
      return keep({ status: "failed", lastError: lastError(error) });
    case "conflict":
      return keep({ status: "conflict", server: null, lastError: lastError(error) });
    case "check":
      return check(outbox, op, error);
  }
}

export const FILE_GONE_MESSAGE = "The file is no longer on this device. Add it again.";
export const DOCUMENT_GONE_MESSAGE = "The document was deleted, so this file wasn't added.";

/**
 * A file in steps (assessment §9.7): a slot, the bytes straight to storage, then confirm (safe to
 * repeat). Once the bytes are in, only confirm is tried again. A document's file then joins it.
 */
async function sendUpload(outbox: Outbox, op: Operation, upload: Upload): Promise<Sent> {
  const file = await outbox.file(op.opId);
  if (!file) {
    const error = new ApiError(FILE_GONE_MESSAGE, { status: 410 });
    return settle(outbox, op, error, { type: "failed" });
  }
  const headers = { [OPERATION_HEADER]: op.opId };
  let step: "store" | "confirm" | "join" = "store";
  try {
    let { fileId } = upload;
    if (!fileId) {
      const slot = await request<UploadSlot>({
        method: "POST",
        url: op.url,
        data: op.body,
        headers,
      });
      const put = await fetch(slot.url, {
        method: "PUT",
        headers: slot.headers,
        body: new Blob([file.bytes], { type: file.type }),
      }).catch(() => null);
      // No answer from storage, or a refusal (a server error, tried 8 times): a new slot next
      // time, and the old one is swept.
      if (!put?.ok)
        throw new ApiError("The upload didn't go through.", { status: put ? 500 : null });
      fileId = slot.fileId;
      await outbox.update(op.opId, { upload: { ...upload, fileId } });
    }
    step = "confirm";
    const confirmed = await request<{ id: string }>({
      method: "POST",
      url: `${op.url}/${fileId}/confirm`,
      headers,
    });
    step = "join";
    if (upload.kind === "document") await joinDocument(upload.documentId, confirmed.id);
    await outbox.synced(op);
    return { synced: true };
  } catch (error) {
    const apiError = normalizeApiError(error);
    const status = apiError.status;
    if (step === "confirm" && (status === 400 || status === 404)) {
      // The bytes never arrived, or the slot was swept: "Try again" starts from a new slot.
      await outbox.update(op.opId, { upload: { ...upload, fileId: undefined } });
    }
    if (step === "join" && (status === 404 || status === 410)) {
      const gone = new ApiError(DOCUMENT_GONE_MESSAGE, { status });
      return settle(outbox, op, gone, { type: "failed" });
    }
    return settle(outbox, op, apiError, outcomeOf(apiError, op));
  }
}

/** Adds a confirmed file to its document's set (`fileIds` replaces it), on the version just read. */
async function joinDocument(documentId: string, fileId: string, tries = 2): Promise<void> {
  const url = `/documents/${documentId}`;
  const document = await request<{ updatedAt: string; files: { id: string }[] }>({ url });
  const ids = document.files.map((file) => file.id);
  if (ids.includes(fileId)) return;
  try {
    await request({
      method: "PATCH",
      url,
      data: { fileIds: [...ids, fileId] },
      headers: { "If-Match": `"${document.updatedAt}"` },
    });
  } catch (error) {
    // Changed between the read and the write: read it again.
    if (normalizeApiError(error).status === 412 && tries > 1) {
      return joinDocument(documentId, fileId, tries - 1);
    }
    throw error;
  }
}

/** A 412: the record changed on the server. Read it and compare (resolve-change.ts). */
async function check(outbox: Outbox, op: Operation, precondition: ApiError): Promise<Sent> {
  let server: Record<string, unknown>;
  try {
    server = await request<Record<string, unknown>>({ url: op.readUrl ?? op.url });
  } catch (error) {
    const apiError = normalizeApiError(error);
    // Deleted meanwhile: a delete is done, an edit conflicts.
    if (apiError.status === 404) {
      return settle(
        outbox,
        op,
        apiError,
        op.kind === "delete" ? { type: "synced" } : { type: "conflict" },
      );
    }
    return settle(outbox, op, apiError, outcomeOf(apiError, op));
  }
  const resolution = resolveChange({
    base: op.base?.fields ?? {},
    mine: op.kind === "delete" ? null : (op.body ?? {}),
    server,
  });
  if (resolution.outcome === "applied") {
    await outbox.synced(op);
    return { synced: true };
  }
  if (resolution.outcome === "rebase" && !op.rebased) {
    // Once, on the server's version: a second 412 means someone is editing it right now.
    const base = op.base?.fields ?? {};
    await outbox.update(op.opId, {
      status: "pending",
      rebased: true,
      // Only what this device changed: the form's other fields may have changed on the server.
      ...(op.kind !== "delete" && { body: changedFields(op.body ?? {}, base) }),
      base: { fields: base, updatedAt: String(server.updatedAt) },
    });
    return send(outbox, op.opId);
  }
  const changes: Partial<Operation> = {
    status: "conflict",
    server,
    conflictFields: resolution.outcome === "conflict" ? resolution.fields : [],
    lastError: lastError(precondition),
  };
  await outbox.update(op.opId, changes);
  return { synced: false, op: { ...op, ...changes } };
}

let soon: ReturnType<typeof setTimeout> | null = null;
let soonForce = false;

/** A sync shortly, once however often it's asked for; `stagger` spreads devices coming back. */
export function syncSoon({ force = false, stagger = false } = {}) {
  // A call already waiting takes this one's `force` too, never drops it.
  soonForce ||= force;
  if (soon) return;
  soon = setTimeout(
    () => {
      soon = null;
      const forced = soonForce;
      soonForce = false;
      void syncNow({ force: forced });
    },
    stagger ? Math.random() * 3_000 : 0,
  );
}

/**
 * When to sync (offline.md §7): at start and whenever a session is restored, when the API answers
 * again, when the page comes back into view, every minute while changes wait, and when another tab
 * queues one. Started once with offline support.
 */
let started = false;

export function startSync() {
  if (started) return;
  started = true;
  let unwatch: (() => void) | null = null;
  const follow = () => {
    unwatch?.();
    unwatch = null;
    const userId = queueingAs();
    if (userId) {
      unwatch = watchOutbox(userId, () => {
        void refreshCounts();
        syncSoon();
      });
    }
    void refreshCounts();
  };

  useSessionStore.subscribe((state, prev) => {
    if (state.session?.user.id !== prev.session?.user.id || state.status !== prev.status) follow();
    if (state.status === "authenticated" && prev.status !== "authenticated") {
      // Signed in again: what waited for it goes now, backoff or not (someone signed in: it can't
      // loop). A newer build is still needed after a 426.
      if (useSyncStore.getState().paused === "sign-in") useSyncStore.setState({ paused: null });
      syncSoon({ force: true });
    }
  });
  let lastForced = 0;
  useConnectivityStore.subscribe((state, prev) => {
    if (state.status !== "online" || prev.status === "online") return;
    // Not every time: a connection whose health check answers while every request fails would
    // otherwise send the queue in a loop.
    const force = Date.now() - lastForced > FORCE_EVERY_MS;
    if (force) lastForced = Date.now();
    syncSoon({ force, stagger: true });
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") syncSoon();
  });
  setInterval(() => {
    if (useSyncStore.getState().waiting > 0) syncSoon();
  }, EVERY_MS);
  follow();
  syncSoon();
}
