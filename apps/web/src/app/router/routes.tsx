import { Navigate, type RouteObject } from "react-router";

import { type AppModule, appModules } from "@/app/modules";
import { RequireAuth, RequireGuest, SessionGate } from "@/app/router/guards";
import type { RouteHandle } from "@/app/router/route-handle";
import { LoadingState } from "@/components/feedback/loading-state";
import { NotFoundState, RouteError } from "@/components/feedback/route-error";
import { AppShell } from "@/components/layout/app-shell";

// Widened from the `as const` registry so optional fields (children, taskRoutes) are visible.
const modules: readonly AppModule[] = appModules;

export const routes: RouteObject[] = [
  {
    // Outside SessionGate: readable by anyone, without waiting for the API to wake.
    errorElement: <RouteError />,
    hydrateFallbackElement: <LoadingState fullScreen />,
    children: [
      { path: "/terms", lazy: () => import("@/features/legal/terms-route") },
      { path: "/privacy", lazy: () => import("@/features/legal/privacy-route") },
    ],
  },
  {
    element: <SessionGate />,
    // Catches errors outside the app shell (e.g. on the sign-in page).
    errorElement: <RouteError />,
    hydrateFallbackElement: <LoadingState fullScreen />,
    children: [
      {
        element: <RequireGuest />,
        children: [
          { path: "/login", lazy: () => import("@/features/auth/login-route") },
          { path: "/register", lazy: () => import("@/features/auth/register-route") },
          { path: "/verify-email", lazy: () => import("@/features/auth/verify-email-route") },
          { path: "/forgot-password", lazy: () => import("@/features/auth/forgot-password-route") },
        ],
      },
      // Signed in or out: an emailed link can be opened anywhere, and a reset signs everyone out.
      { path: "/reset-password", lazy: () => import("@/features/auth/reset-password-route") },
      { path: "/unsubscribe", lazy: () => import("@/features/auth/unsubscribe-route") },
      {
        element: <RequireAuth />,
        children: [
          // Full-page task flows (wizards) render without the sidebar shell.
          ...modules.flatMap((appModule) => appModule.taskRoutes ?? []),
          // Fixed: the API's OAuth metadata names it (modules/mcp/mcp.constants.ts).
          { path: "/connect-app", lazy: () => import("@/features/settings/connect-app-route") },
          {
            element: <AppShell />,
            children: [
              {
                // Page errors render inside the shell, so navigation keeps working.
                errorElement: <RouteError />,
                children: [
                  { index: true, element: <Navigate to="/dashboard" replace /> },
                  ...modules.map((appModule): RouteObject => ({
                    path: appModule.path,
                    handle: { title: appModule.title } satisfies RouteHandle,
                    children: [
                      { index: true, lazy: appModule.lazy },
                      ...(appModule.children ?? []),
                    ],
                  })),
                  {
                    path: "/invitation",
                    lazy: () => import("@/features/garage/invitation-route"),
                    handle: { title: "Vehicle invitation" } satisfies RouteHandle,
                  },
                  {
                    path: "*",
                    element: <NotFoundState />,
                    handle: { title: "Not found" } satisfies RouteHandle,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
];
