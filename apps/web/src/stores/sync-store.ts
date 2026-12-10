import { create } from "zustand";

/** What the sync engine reports about this account's queue (lib/offline/sync-engine.ts). */
export interface SyncState {
  /** Changes still to send (pending, being sent, waiting to retry). */
  waiting: number;
  /** Need the person: waiting on a stuck change, refused by the server, or changed elsewhere too. */
  blocked: number;
  failed: number;
  conflict: number;
  syncing: boolean;
  /** Nothing is sent until the person signs in again, or reloads a newer AutoMate. */
  paused: "sign-in" | "update" | null;
  lastSyncedAt: number | null;
}

export const useSyncStore = create<SyncState>()(() => ({
  waiting: 0,
  blocked: 0,
  failed: 0,
  conflict: 0,
  syncing: false,
  paused: null,
  lastSyncedAt: null,
}));

/** Changes on this device the server hasn't taken: waiting, or needing the person. */
export const unsynced = ({ waiting, blocked, failed, conflict }: SyncState) =>
  waiting + blocked + failed + conflict;
