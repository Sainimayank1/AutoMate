import { useEffect } from "react";
import { Navigate, Outlet, ScrollRestoration, useLocation } from "react-router";

import { returnTo } from "@/app/router/return-to";
import { LoadingState } from "@/components/feedback/loading-state";
import { refreshSession } from "@/lib/api-client";
import { isSignedIn, useSessionStore } from "@/stores/session-store";

/** Root route: restores the session from the refresh cookie once, before any guard decides. */
export function SessionGate() {
  const status = useSessionStore((state) => state.status);

  useEffect(() => {
    if (status === "unknown") void refreshSession();
  }, [status]);

  if (status === "unknown") return <LoadingState fullScreen label="Loading AutoMate…" />;
  return (
    <>
      {/* New pages start at the top (or at their #hash); back/forward restores the position. */}
      <ScrollRestoration />
      <Outlet />
    </>
  );
}

/**
 * Authenticated routes, also open to a session carried on offline. Remembers where the user was
 * headed so sign-in can return there.
 */
export function RequireAuth() {
  const signedIn = useSessionStore((state) => isSignedIn(state.status));
  const location = useLocation();

  if (!signedIn) return <Navigate to="/login" replace state={{ from: location }} />;
  return <Outlet />;
}

/** Sign-in and registration. A signed-in user (including one who just signed in) moves on. */
export function RequireGuest() {
  const signedIn = useSessionStore((state) => isSignedIn(state.status));
  const from = (useLocation().state as { from?: unknown } | null)?.from;

  if (signedIn) return <Navigate to={returnTo(from)} replace />;
  return <Outlet />;
}
