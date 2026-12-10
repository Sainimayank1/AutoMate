import type { AuthSession, UserProfile } from "@automate/shared";
import { type DBSchema, type IDBPDatabase, openDB } from "idb";

/**
 * An account that may open AutoMate on this device without a connection: one signed in with
 * "Keep me signed in". No token is kept, only who it is and when the server last vouched for it
 * (docs/architecture/offline.md).
 */
export interface OfflineAccount {
  userId: string;
  /** Shown while offline; without the photo link, which expires within the hour anyway. */
  profile: UserProfile;
  /** When the server last confirmed the session (ms since epoch). */
  confirmedAt: number;
}

interface RegistrySchema extends DBSchema {
  accounts: { key: string; value: OfflineAccount };
}

const REGISTRY = "automate-offline";
const VERSION = 1;

/** The refresh cookie's sliding lifetime (SESSION_TTL_MS in the API): offline use can't outlast it. */
export const OFFLINE_GRACE_MS = 30 * 24 * 60 * 60 * 1000;

let opening: Promise<IDBPDatabase<RegistrySchema> | null> | null = null;

/**
 * Opens the registry once per page, upgrading it step by step from any older version. Null when
 * the browser refuses storage (blocked, private modes, a failed upgrade): the app then works
 * online only, exactly as without offline support.
 */
function registry() {
  opening ??= openDB<RegistrySchema>(REGISTRY, VERSION, {
    upgrade(db, oldVersion) {
      if (oldVersion < 1) db.createObjectStore("accounts", { keyPath: "userId" });
    },
    // A newer version in another tab wants to upgrade: let go of ours so it isn't stuck.
    blocking() {
      void opening?.then((db) => db?.close());
      opening = null;
    },
    // The browser closed it (e.g. site data cleared): reopen on next use.
    terminated() {
      opening = null;
    },
  }).catch((error: unknown) => {
    console.error("Offline storage is unavailable", error);
    opening = null;
    return null;
  });
  return opening;
}

/**
 * Called whenever the server issues a session. A "Keep me signed in" session is kept for offline
 * use; every other account on this device is forgotten, so a second account never sees the first.
 */
export async function rememberAccount({
  user,
  persistent,
}: Pick<AuthSession, "user"> & { persistent?: boolean }) {
  const db = await registry();
  if (!db) return;
  const tx = db.transaction("accounts", "readwrite");
  for (const userId of await tx.store.getAllKeys()) {
    if (!persistent || userId !== user.id) await tx.store.delete(userId);
  }
  if (persistent) {
    await tx.store.put({
      userId: user.id,
      profile: { ...user, avatarUrl: null },
      confirmedAt: Date.now(),
    });
  }
  await tx.done;
}

/** The account that may carry on offline: the last one the server confirmed within the grace period. */
export async function offlineAccount(now = Date.now()): Promise<OfflineAccount | null> {
  const accounts = (await (await registry())?.getAll("accounts")) ?? [];
  const latest = accounts.sort((a, b) => b.confirmedAt - a.confirmedAt)[0];
  return latest && now - latest.confirmedAt < OFFLINE_GRACE_MS ? latest : null;
}

/** The session ended (signed out, expired, revoked, account deleted): nothing stays on the device. */
export async function forgetAccounts() {
  await (await registry())?.clear("accounts");
}

/** Offline support is off in this build: delete what an earlier build kept (rollback). */
export function dropRegistry() {
  try {
    indexedDB.deleteDatabase(REGISTRY);
  } catch {
    // No IndexedDB in this browser: nothing was kept.
  }
}
