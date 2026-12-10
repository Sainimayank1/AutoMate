import type { UserProfile } from "@automate/shared";
import { create } from "zustand";

export type Session = {
  user: UserProfile;
  /** Null while offline: the session goes on from this device until the server can confirm it. */
  accessToken: string | null;
  /** "Keep me signed in" (`AuthSession.persistent`); only these sessions keep data for offline use. */
  persistent?: boolean;
};

/**
 * `unknown` until the start-up refresh has run; routes wait for it before deciding.
 * `offline`: the refresh got no answer, and this device holds a "Keep me signed in" account that
 * may carry on without a connection (docs/architecture/offline.md).
 */
export type SessionStatus = "unknown" | "authenticated" | "offline" | "anonymous";

/** Signed in, online or offline: what the app's routes need. */
export const isSignedIn = (status: SessionStatus) =>
  status === "authenticated" || status === "offline";

type SessionState = {
  status: SessionStatus;
  session: Session | null;
  setSession: (session: Session) => void;
  setOffline: (user: UserProfile) => void;
  clearSession: () => void;
};

/** Per-account browser data; removed when a session ends so the next account can't see it. */
export const RECENT_SEARCHES_KEY = "automate.recent-searches";

/**
 * In memory only: access tokens must not live in localStorage. A page load restores the
 * session through the httpOnly refresh cookie (see `refreshSession` in lib/api-client).
 */
export const useSessionStore = create<SessionState>()((set) => ({
  status: "unknown",
  session: null,
  setSession: (session) => set({ session, status: "authenticated" }),
  setOffline: (user) =>
    set({ session: { user, accessToken: null, persistent: true }, status: "offline" }),
  clearSession: () => {
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      // Storage blocked: nothing was kept.
    }
    set({ session: null, status: "anonymous" });
  },
}));
