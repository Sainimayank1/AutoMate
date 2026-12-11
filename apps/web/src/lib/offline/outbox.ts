import { type DBSchema, deleteDB, type IDBPDatabase, openDB } from "idb";

/**
 * Changes saved on this device that the server hasn't taken yet (docs/architecture/offline.md §7).
 * Each account has its own database, apart from the kept queries: ending a session deletes those,
 * never this, so nothing saved is lost before it syncs. Only the signed-in account's is ever
 * opened, so one account's changes are never sent with another's token.
 */

/** "upload": a file kept on the device, sent in steps once its record exists (offline.md §8). */
export type OperationKind = "create" | "update" | "delete" | "action" | "upload";
export type OperationStatus =
  /** Waiting its turn (also right after a reload cut a send short: sending again is safe). */
  | "pending"
  | "syncing"
  /** No answer or a server error: tried again at `nextAttemptAt`. */
  | "retry-wait"
  /** Waits on an earlier change (`blockedBy`) that failed or conflicts. */
  | "blocked"
  /** The server refused it (`lastError`); the person fixes or discards it. */
  | "failed"
  /** Changed or deleted on the server too; the person decides. */
  | "conflict";

const isGroup = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** `{ a: { x } }` then `{ a: { y } }` is `{ a: { x, y } }`; anything else, the later one wins. */
export function mergeGroups(
  earlier: Record<string, unknown> = {},
  later: Record<string, unknown> = {},
): Record<string, unknown> {
  const merged = { ...earlier };
  for (const [key, value] of Object.entries(later)) {
    const before = merged[key];
    merged[key] = isGroup(before) && isGroup(value) ? { ...before, ...value } : value;
  }
  return merged;
}

/** One change, replayed as the request the page would have made. */
export interface Change {
  /** e.g. "fuel-entry", "vehicle": for messages and the Sync centre. */
  entity: string;
  /** The record's id; a create's is made on the device and becomes the server's. */
  entityId: string;
  kind: OperationKind;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  url: string;
  /** Where the record is read after a 412, when not `url` (trip costs). */
  readUrl?: string;
  body?: Record<string, unknown>;
  /** The record as the device saw it, for edits and deletes: `updatedAt` goes in `If-Match`. */
  base?: { updatedAt?: string; fields: Record<string, unknown> };
  /** Ids of records it needs (its vehicle, its trip): a create of one still queued runs first. */
  refs?: string[];
  /** Shown to the person: "Fill-up · 10/12/2026". */
  label: string;
  /** What it does, when "New", "Edited"… doesn't say it: "Dismissed", "Marked done". */
  verb?: string;
  /** Gone from the server (404) means nothing's left to do: a notification already cleared. */
  goneIsDone?: boolean;
  /** Grouped fields (settings): edits queued one after another merge inside each group too. */
  mergeGroups?: boolean;
  /** For an upload: what the file joins, and the storage slot once its bytes are there. */
  upload?: Upload;
}

/** A file waiting to upload. `url` (the change's) takes the slot; `${url}/<fileId>/confirm` ends it. */
export type UploadTarget =
  { kind: "document"; documentId: string } | { kind: "attachment"; owner: string; ownerId: string };
export type Upload = UploadTarget & {
  /** Set once the bytes are in storage: a later try only confirms. */
  fileId?: string;
};

/** A file's bytes, kept with its upload (as an ArrayBuffer: every browser stores those). */
export interface StoredFile {
  opId: string;
  name: string;
  type: string;
  size: number;
  bytes: ArrayBuffer;
}

export interface Operation extends Change {
  opId: string;
  /** Recording order; replay follows it. */
  seq: number;
  userId: string;
  /** Queued creates this one needs (from `refs`). */
  dependsOn: string[];
  status: OperationStatus;
  /** Sends tried. Merged into only while 0: once sent, the server may already have it. */
  attempts: number;
  nextAttemptAt: number;
  /** The label of the change it waits on, when blocked. */
  blockedBy?: string;
  /** The person said an old create (over 90 days) should still be sent. */
  confirmed?: boolean;
  /** Sent again once on the server's version after a 412 (resolve-change.ts). */
  rebased?: boolean;
  lastError?: {
    status: number | null;
    code: string | null;
    message: string;
    fieldErrors: Record<string, string>;
  };
  /** On a conflict: the server's record, and the fields both sides changed. */
  server?: Record<string, unknown> | null;
  conflictFields?: string[];
  createdAt: number;
  updatedAt: number;
  schemaVersion: 1;
  clientBuild: string;
}

export interface Synced {
  opId: string;
  entity: string;
  entityId: string;
  kind: OperationKind;
  label: string;
  verb?: string;
  syncedAt: number;
}

interface OutboxSchema extends DBSchema {
  operations: { key: string; value: Operation; indexes: { seq: number } };
  synced: { key: string; value: Synced; indexes: { syncedAt: number } };
  files: { key: string; value: StoredFile };
}

const DATABASE_PREFIX = "automate-outbox:";
const RECENT = 50;

declare const __BUILD_ID__: string;

export type Outbox = Awaited<ReturnType<typeof outboxFor>>;
const open = new Map<string, Promise<IDBPDatabase<OutboxSchema>>>();

async function connect(userId: string) {
  let opening = open.get(userId);
  if (!opening) {
    opening = openDB<OutboxSchema>(DATABASE_PREFIX + userId, 2, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) {
          db.createObjectStore("operations", { keyPath: "opId" }).createIndex("seq", "seq");
          db.createObjectStore("synced", { keyPath: "opId" }).createIndex("syncedAt", "syncedAt");
        }
        if (oldVersion < 2) db.createObjectStore("files", { keyPath: "opId" });
      },
      // Another tab upgrades it: let go of ours.
      blocking() {
        void opening?.then((db) => db.close());
        open.delete(userId);
      },
      terminated() {
        open.delete(userId);
      },
    });
    open.set(userId, opening);
    opening.catch(() => open.delete(userId));
  }
  return opening;
}

/** Tells this account's other tabs that its queue changed. */
function announce(userId: string) {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(DATABASE_PREFIX + userId);
  channel.postMessage("changed");
  channel.close();
}

/** Deletes the account's queue for good: signing out and deleting what hadn't synced. */
/**
 * How many other accounts left changes on this device (they sync when that account signs in
 * here again). Only counted, never read. 0 where the browser can't list its databases.
 */
export async function waitingElsewhere(userId: string): Promise<number> {
  if (typeof indexedDB === "undefined" || !indexedDB.databases) return 0;
  const others = (await indexedDB.databases().catch(() => []))
    .map(({ name }) => name ?? "")
    .filter((name) => name.startsWith(DATABASE_PREFIX) && name !== DATABASE_PREFIX + userId);
  const counts = await Promise.all(
    others.map(async (name) => {
      try {
        const db = await openDB(name);
        try {
          return db.objectStoreNames.contains("operations") ? await db.count("operations") : 0;
        } finally {
          db.close();
        }
      } catch {
        return 0;
      }
    }),
  );
  return counts.filter((count) => count > 0).length;
}

export async function discardOutbox(userId: string) {
  const opening = open.get(userId);
  open.delete(userId);
  await opening?.then((db) => db.close()).catch(() => undefined);
  // Other tabs let go of theirs on the version change (`blocking` above).
  await deleteDB(DATABASE_PREFIX + userId);
  announce(userId);
}

/** Calls `onChange` when another tab changes the account's queue. Returns the unsubscribe. */
export function watchOutbox(userId: string, onChange: () => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => undefined;
  const channel = new BroadcastChannel(DATABASE_PREFIX + userId);
  channel.onmessage = onChange;
  return () => channel.close();
}

const waiting = (op: Operation) =>
  op.status === "pending" || op.status === "syncing" || op.status === "retry-wait";
/** Never sent: still safe to change in place. */
const unsent = (op: Operation) => op.status === "pending" && op.attempts === 0;

/** The account's queue. Rejects when the browser refuses storage: the caller must not say "saved". */
export async function outboxFor(userId: string) {
  const db = await connect(userId);

  /** Every queued change, oldest first. */
  const all = () => db.getAllFromIndex("operations", "seq");

  /** The changes that need this one, and those that need them. */
  async function dependents(opId: string): Promise<Operation[]> {
    const gone = new Set([opId]);
    const found: Operation[] = [];
    for (const op of await all()) {
      if (op.dependsOn.some((id) => gone.has(id))) {
        gone.add(op.opId);
        found.push(op);
      }
    }
    return found;
  }

  return {
    userId,
    all,

    /**
     * Records a change, merged with the ones still unsent for the same record so the queue stays
     * short: an edit joins the create or edit before it (keeping the first edit's base), a delete
     * replaces an edit, and a delete of a create never sent drops both, with everything queued on
     * top of it (as the server would delete them with it). Returns the operation that will be
     * sent, or null when nothing is left to send.
     */
    async add(
      change: Change,
      opId: string = crypto.randomUUID(),
      file?: Omit<StoredFile, "opId">,
    ): Promise<Operation | null> {
      const tx = db.transaction(["operations", "files"], "readwrite");
      const store = tx.objectStore("operations");
      const ops = await store.index("seq").getAll();
      const now = Date.now();
      const queued = ops.filter((op) => op.entityId === change.entityId && unsent(op));
      const latest = queued.at(-1);
      let result: Operation | null;

      if (
        change.kind === "update" &&
        latest &&
        latest.kind !== "delete" &&
        latest.kind !== "action"
      ) {
        result = {
          ...latest,
          body: change.mergeGroups
            ? mergeGroups(latest.body, change.body)
            : { ...latest.body, ...change.body },
          base: latest.kind === "update" ? keepFirst(latest.base, change.base) : latest.base,
          label: change.label,
          // Still a "New" record; otherwise the latest says what it does ("Marked unread").
          verb: latest.kind === "create" ? latest.verb : change.verb,
          updatedAt: now,
        };
        await store.put(result);
      } else if (change.kind === "delete" && queued.some((op) => op.kind === "create")) {
        const dropped = new Set(queued.map((op) => op.opId));
        // Everything queued on top of a dropped create goes with it.
        for (const op of ops) {
          if (op.dependsOn.some((id) => dropped.has(id))) dropped.add(op.opId);
        }
        for (const id of dropped) {
          await store.delete(id);
          await tx.objectStore("files").delete(id);
        }
        result = null;
      } else if (change.kind === "delete" && latest?.kind === "update") {
        result = {
          ...latest,
          kind: "delete",
          method: change.method,
          url: change.url,
          body: undefined,
          base: keepFirst(latest.base, change.base),
          label: change.label,
          verb: change.verb,
          updatedAt: now,
        };
        await store.put(result);
      } else {
        const refs = new Set(change.refs ?? []);
        result = {
          ...change,
          opId,
          seq: (ops.at(-1)?.seq ?? 0) + 1,
          userId,
          // Its own record's create too (an action on a schedule added offline).
          dependsOn: ops
            .filter(
              (op) =>
                op.kind === "create" && (refs.has(op.entityId) || op.entityId === change.entityId),
            )
            .map((op) => op.opId),
          status: "pending",
          attempts: 0,
          nextAttemptAt: 0,
          createdAt: now,
          updatedAt: now,
          schemaVersion: 1,
          clientBuild: __BUILD_ID__,
        };
        await store.add(result);
        if (file) await tx.objectStore("files").put({ ...file, opId });
      }
      await tx.done;
      announce(userId);
      return result;
    },

    /**
     * Marks it as being sent and returns it as stored now (never a copy read earlier, which an
     * edit may have been merged into since). Null when it's gone or no longer waiting.
     */
    async claim(opId: string): Promise<Operation | null> {
      const tx = db.transaction("operations", "readwrite");
      const op = await tx.store.get(opId);
      if (!op || !(waiting(op) || op.status === "blocked")) {
        await tx.done;
        return null;
      }
      const claimed: Operation = {
        ...op,
        status: "syncing",
        attempts: op.attempts + 1,
        updatedAt: Date.now(),
      };
      await tx.store.put(claimed);
      await tx.done;
      return claimed;
    },

    /** Updates a queued change (its status after a send, a rebase). */
    async update(opId: string, changes: Partial<Operation>) {
      const tx = db.transaction("operations", "readwrite");
      const op = await tx.store.get(opId);
      if (op) await tx.store.put({ ...op, ...changes, opId, updatedAt: Date.now() });
      await tx.done;
      announce(userId);
    },

    /** The server has it: off the queue, onto the recently synced list (the last 50). */
    async synced(op: Operation) {
      const tx = db.transaction(["operations", "synced", "files"], "readwrite");
      await tx.objectStore("operations").delete(op.opId);
      await tx.objectStore("files").delete(op.opId);
      const recent = tx.objectStore("synced");
      await recent.put({
        opId: op.opId,
        entity: op.entity,
        entityId: op.entityId,
        kind: op.kind,
        label: op.label,
        verb: op.verb,
        syncedAt: Date.now(),
      });
      const extra = (await recent.count()) - RECENT;
      if (extra > 0) {
        let cursor = await recent.index("syncedAt").openCursor();
        for (let i = 0; i < extra && cursor; i++) {
          await cursor.delete();
          cursor = await cursor.continue();
        }
      }
      await tx.done;
      announce(userId);
    },

    /** The last changes the server took, newest first. */
    async recent(): Promise<Synced[]> {
      return (await db.getAllFromIndex("synced", "syncedAt")).reverse();
    },

    /** An upload's file; undefined when the browser has let it go. */
    file: (opId: string) => db.get("files", opId),

    dependents,

    /** Drops a change the person gave up, with every change that needs it (and their files). */
    async discard(opId: string) {
      const ids = [opId, ...(await dependents(opId)).map((op) => op.opId)];
      const tx = db.transaction(["operations", "files"], "readwrite");
      for (const id of ids) {
        await tx.objectStore("operations").delete(id);
        await tx.objectStore("files").delete(id);
      }
      await tx.done;
      announce(userId);
    },

    /** How many changes wait, and how many need the person. */
    async counts() {
      const ops = await all();
      const count = (test: (op: Operation) => boolean) => ops.filter(test).length;
      return {
        waiting: count(waiting),
        blocked: count((op) => op.status === "blocked"),
        failed: count((op) => op.status === "failed"),
        conflict: count((op) => op.status === "conflict"),
      };
    },
  };
}

function keepFirst(first: Change["base"], next: Change["base"]): Change["base"] {
  if (!first) return next;
  return { updatedAt: first.updatedAt, fields: { ...next?.fields, ...first.fields } };
}
