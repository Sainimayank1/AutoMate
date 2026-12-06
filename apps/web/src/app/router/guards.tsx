import { useEffect } from "react";
import { Navigate, Outlet, ScrollRestoration, useLocation } from "react-router";

import { returnTo } from "@/app/router/return-to";
import { LoadingState } from "@/components/feedback/loading-state";
import { refreshSession } from "@/lib/api-client";
import { useSessionStore } from "@/stores/session-store";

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

/** Authenticated routes. Remembers where the user was headed so sign-in can return there. */
export function RequireAuth() {
  const isSignedIn = useSessionStore((state) => state.status === "authenticated");
  const location = useLocation();

  if (!isSignedIn) return <Navigate to="/login" replace state={{ from: location }} />;
  return <Outlet />;
}

/** Sign-in and registration. A signed-in user (including one who just signed in) moves on. */
export function RequireGuest() {
  const isSignedIn = useSessionStore((state) => state.status === "authenticated");
  const from = (useLocation().state as { from?: unknown } | null)?.from;

  if (isSignedIn) return <Navigate to={returnTo(from)} replace />;
  return <Outlet />;
}
