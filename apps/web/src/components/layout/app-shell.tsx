import { lazy, Suspense } from "react";
import { Outlet } from "react-router";

import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { BottomNav } from "@/components/layout/bottom-nav";
import { OfflineNotice } from "@/components/layout/offline-notice";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { PreferenceSync } from "@/features/settings/components/preference-sync";
import { offlineEnabled } from "@/lib/env";
import { useRegionalStore } from "@/stores/regional-store";

// The warm-up reaches into several features' queries: keep them out of the startup chunk.
const PrepareOffline = lazy(() =>
  import("@/components/layout/prepare-offline").then((module) => ({
    default: module.PrepareOffline,
  })),
);

// shadcn's SidebarProvider writes this cookie but only Next.js reads it back; restore it here.
const sidebarStartsOpen = () => !document.cookie.includes("sidebar_state=false");

/** Authenticated layout: sidebar (drawer on mobile) + header + routed page. */
export function AppShell() {
  // Values are formatted while rendering, so new regional preferences re-render the page.
  const regional = useRegionalStore((state) => JSON.stringify(state.regional));
  return (
    <SidebarProvider defaultOpen={sidebarStartsOpen()}>
      <AppSidebar />
      {/* Room for the phone's bottom nav, so nothing hides behind it. */}
      <SidebarInset className="min-w-0 pb-20 md:pb-0">
        <AppHeader />
        <OfflineNotice />
        {offlineEnabled() && (
          <Suspense>
            <PrepareOffline />
          </Suspense>
        )}
        <PreferenceSync />
        <Outlet key={regional} />
      </SidebarInset>
      <BottomNav />
    </SidebarProvider>
  );
}
