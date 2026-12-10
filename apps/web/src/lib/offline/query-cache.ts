import {
  type AsyncStorage,
  experimental_createQueryPersister,
} from "@tanstack/query-persist-client-core";
import {
  type DefaultError,
  type FetchQueryOptions,
  onlineManager,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { type DBSchema, deleteDB, type IDBPDatabase, openDB } from "idb";

import { isNotFound } from "@/lib/api-error";
import { OFFLINE_GRACE_MS } from "@/lib/offline/accounts";
import { shouldRetryQuery } from "@/lib/query-client";
import { useConnectivityStore } from "@/stores/connectivity-store";

/**
 * Offline reads (docs/architecture/offline.md §5). Each query a page fetches is kept in the
 * signed-in account's own IndexedDB database, and restored when a page asks for one that isn't in
 * memory, online or not. Only for "Keep me signed in" accounts; deleted when the session ends.
 */

/** Bump only when kept data would break the current build (a changed shape), not per deploy. */
const CACHE_VERSION = "1";
const DATABASE_PREFIX = "automate-offline:";

/** What may be kept on the device, by query key. A new key stays online-only until listed here. */
const KEPT: QueryKey[] = [
  ["vehicles"],
  ["dashboard"],
  ["fuel"],
  ["fuel-stations"],
  ["expenses"],
  ["expense-categories"],
  ["maintenance"],
  ["documents"],
  ["trips"],
  ["diagnostics"],
  ["notifications"],
  ["reminders"],
  ["attachments"],
  ["settings", "preferences"],
  // Full copies of five lists, for filtering offline (local-lists.ts).
  ["offline-copy"],
];
/** Never kept: signed file links (they expire within the hour) and the fault code library (in the app's files). */
const NOT_KEPT: QueryKey[] = [
  ["documents", "link"],
  ["diagnostics", "dtc-library"],
];

const under = (key: QueryKey, prefix: QueryKey) =>
  prefix.every((part, index) => key[index] === part);

export const keptOffline = (key: QueryKey) =>
  KEPT.some((prefix) => under(key, prefix)) && !NOT_KEPT.some((prefix) => under(key, prefix));

interface CacheSchema extends DBSchema {
  queries: { key: string; value: string };
}

/** One account's kept queries. Every call is a no-op once closed, so a late write can't recreate it. */
function accountCache(userId: string) {
  let closed = false;
  let opening: Promise<IDBPDatabase<CacheSchema> | null> | null = null;
  const connect = () =>
    (opening ??= openDB<CacheSchema>(DATABASE_PREFIX + userId, 1, {
      upgrade(db, oldVersion) {
        if (oldVersion < 1) db.createObjectStore("queries");
      },
      // Another tab deletes it (signed out there) or upgrades it: let go of ours.
      blocking() {
        void opening?.then((db) => db?.close());
        opening = null;
      },
      terminated() {
        opening = null;
      },
    }).catch((error: unknown) => {
      console.error("Offline data storage is unavailable", error);
      opening = null;
      return null;
    }));

  // Storage problems (quota, a cleared site) cost offline data, never the page.
  const run = async <T>(task: (db: IDBPDatabase<CacheSchema>) => Promise<T>) => {
    const db = closed ? null : await connect();
    if (!db || closed) return undefined;
    try {
      return await task(db);
    } catch (error) {
      console.warn("Offline data wasn't read or saved", error);
      return undefined;
    }
  };

  const storage: AsyncStorage<string> = {
    getItem: (key) => run((db) => db.get("queries", key)),
    setItem: (key, value) => run((db) => db.put("queries", value, key)),
    removeItem: async (key) => {
      await run((db) => db.delete("queries", key));
    },
    entries: async () =>
      (await run(async (db) => {
        const tx = db.transaction("queries");
        const [keys, values] = await Promise.all([tx.store.getAllKeys(), tx.store.getAll()]);
        return keys.map((key, index): [string, string] => [key, values[index]!]);
      })) ?? [],
  };

  return {
    userId,
    storage,
    persister: experimental_createQueryPersister({
      storage,
      buster: CACHE_VERSION,
      // Like the account itself: nothing older than the refresh cookie could be.
      maxAge: OFFLINE_GRACE_MS,
      prefix: "query",
      filters: { predicate: (query) => keptOffline(query.queryKey) },
      // Asked below instead: the persister's own refetch leaves its failure unhandled.
      refetchOnRestore: false,
    }),
    close() {
      closed = true;
      void opening?.then((db) => db?.close());
      opening = null;
    },
  };
}

let current: ReturnType<typeof accountCache> | null = null;

/** Thrown in place of a request to see whether a view was kept, without asking the server. */
const NOTHING_KEPT = Symbol("nothing kept");

/** Resolves once the API can be reached again; rejects if the fetch is cancelled meanwhile. */
const backOnline = (signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const stop = onlineManager.subscribe((online) => {
      if (!online) return;
      stop();
      resolve();
    });
    signal.addEventListener(
      "abort",
      () => {
        stop();
        reject(signal.reason);
      },
      { once: true },
    );
  });

function setPersister(client: QueryClient, account: ReturnType<typeof accountCache> | null) {
  const persisterFn = account?.persister.persisterFn;
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    ...defaults,
    queries: {
      ...defaults.queries,
      persister:
        persisterFn &&
        (async (queryFn, context, query) => {
          if (query.state.data !== undefined) {
            // Offline, a refresh of what's on screen waits for the connection instead of failing,
            // so pages keep showing it (offline.md §5).
            if (!onlineManager.isOnline()) await backOnline(context.signal);
            return persisterFn(queryFn, context, query);
          }
          const local = onlineManager.isOnline() ? undefined : query.meta?.offline;
          let asked = false;
          const data = await persisterFn(
            (inner) => {
              asked = true;
              return local ? Promise.reject(NOTHING_KEPT) : queryFn(inner);
            },
            context,
            query,
          ).catch(async (error: unknown) => {
            if (error !== NOTHING_KEPT || !local) throw error;
            // Offline and this view wasn't kept: work it out from the list's full copy.
            const answer = await local(client).catch(() => undefined);
            if (!answer) return queryFn(context);
            // Dated like the copy, once TanStack has stamped its own time (as a restore does).
            setTimeout(() => query.setState({ dataUpdatedAt: answer.updatedAt }), 0);
            return answer.data as Awaited<ReturnType<typeof queryFn>>;
          });
          // A kept copy showed: ask the server anyway, however fresh it looks, as a reload did.
          if (!asked) setTimeout(() => void query.fetch().catch(() => undefined), 0);
          return data;
        }),
    },
  });
}

/** Deletes every account's kept queries except `keep`'s. */
async function dropAccounts(keep: string | null) {
  const names = indexedDB.databases
    ? (await indexedDB.databases()).map((db) => db.name ?? "")
    : [current ? DATABASE_PREFIX + current.userId : ""];
  await Promise.all(
    names
      .filter((name) => name.startsWith(DATABASE_PREFIX) && name !== DATABASE_PREFIX + keep)
      .map((name) => deleteDB(name)),
  );
}

/** Keeps this account's queries from now on; one account per device, so any other's go. */
export function keepQueriesFor(client: QueryClient, userId: string) {
  if (current?.userId === userId) return;
  current?.close();
  current = accountCache(userId);
  setPersister(client, current);
  void dropAccounts(userId).catch(() => undefined);
  void current.persister.persisterGc().catch(() => undefined);
}

const WARM_UP = "meta-warm-up";

/** When this account last prepared for offline (ms since epoch; 0 for never or not kept). */
export async function lastWarmUp() {
  return Number(await current?.storage.getItem(WARM_UP)) || 0;
}

export async function markWarmUp() {
  await current?.storage.setItem(WARM_UP, String(Date.now()));
}

/**
 * Fetches a query from the server now and keeps the answer. A plain prefetch would restore the
 * kept copy instead of asking the server.
 */
export async function refreshKept<T, TKey extends QueryKey>(
  client: QueryClient,
  options: FetchQueryOptions<T, DefaultError, T, TKey>,
) {
  const data = await client.fetchQuery({ ...options, staleTime: 0, persister: undefined });
  const query = client.getQueryCache().find({ queryKey: options.queryKey, exact: true });
  if (query && keptOffline(query.queryKey)) await current?.persister.persistQuery(query);
  return data;
}

/** The session ended, or isn't one to keep: nothing more is written, and every kept query goes. */
export async function forgetQueries(client: QueryClient) {
  current?.close();
  current = null;
  setPersister(client, null);
  await dropAccounts(null).catch((error: unknown) => {
    console.error("Couldn't delete offline data", error);
  });
}

/**
 * Query defaults for a device that may be offline (offline.md §5). Called once at start.
 * TanStack's online state follows the connectivity store, not the browser's flag.
 */
export function configureOfflineQueries(client: QueryClient) {
  const defaults = client.getDefaultOptions();
  client.setDefaultOptions({
    queries: {
      ...defaults.queries,
      // The query function runs even offline: that's where kept data is restored.
      networkMode: "offlineFirst",
      // Without a connection, show what's kept (or "Not available offline") now, not after retries.
      retry: (count, error) => onlineManager.isOnline() && shouldRetryQuery(count, error),
    },
    // Writes stay online-only and fail at once, as before, until the outbox (phase 4).
    mutations: { ...defaults.mutations, networkMode: "always" },
  });

  onlineManager.setEventListener((setOnline) => {
    setOnline(useConnectivityStore.getState().status === "online");
    return useConnectivityStore.subscribe((state) => setOnline(state.status === "online"));
  });

  // A write's answer put straight into the cache (setQueryData) skips the persister: keep it too.
  client.getQueryCache().subscribe((event) => {
    if (
      event.type === "updated" &&
      event.action.type === "success" &&
      event.action.manual &&
      keptOffline(event.query.queryKey)
    ) {
      void current?.persister.persistQuery(event.query).catch(() => undefined);
    }
    // The server says it's gone (deleted, or moved to another account): no copy may show it.
    if (
      event.type === "updated" &&
      event.action.type === "error" &&
      isNotFound(event.action.error) &&
      event.query.state.data !== undefined
    ) {
      const { query } = event;
      queueMicrotask(() => query.setState({ data: undefined, dataUpdatedAt: 0, status: "error" }));
      void current?.storage.removeItem(`query-${query.queryHash}`);
    }
  });
}
