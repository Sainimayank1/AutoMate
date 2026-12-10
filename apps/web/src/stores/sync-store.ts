import { create } from "zustand";

import type { Connectivity } from "@/stores/connectivity-store";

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

export type SyncHeadline = {
  state: "update" | "sign-in" | "review" | "offline" | "syncing" | "waiting";
  /** Short, for the header. */
  label: string;
  /** A sentence, for the Sync centre and the header's accessible name. */
  detail: string;
};

const changes = (count: number) => (count === 1 ? "1 change" : `${count} changes`);

/** What this device's changes need, most urgent first; null when there's nothing to say. */
export function syncHeadline(sync: SyncState, connection: Connectivity): SyncHeadline | null {
  const review = sync.failed + sync.conflict;
  const waiting = sync.waiting + sync.blocked;
  if (sync.paused === "update") {
    return {
      state: "update",
      label: "Update to sync",
      detail: "This version of AutoMate can't sync any more. Reload to update it.",
    };
  }
  if (sync.paused === "sign-in") {
    return {
      state: "sign-in",
      label: "Sign in to sync",
      detail: "Sign in again to send what's saved on this device.",
    };
  }
  if (review) {
    return {
      state: "review",
      label: `${review} to review`,
      detail: `${changes(review)} couldn't sync and ${review === 1 ? "needs" : "need"} you.`,
    };
  }
  if (connection !== "online") {
    const offline = connection === "offline" ? "Offline" : "Can't reach AutoMate";
    return {
      state: "offline",
      label: waiting ? `${offline} · ${waiting} waiting` : offline,
      detail: waiting
        ? `${offline}. ${changes(waiting)} will sync when you're back online.`
        : `${offline}. You're seeing what's saved on this device.`,
    };
  }
  if (sync.syncing) return { state: "syncing", label: "Syncing", detail: "Syncing your changes." };
  if (waiting) {
    return {
      state: "waiting",
      label: `${waiting} waiting`,
      detail: `${changes(waiting)} waiting to sync.`,
    };
  }
  return null;
}
