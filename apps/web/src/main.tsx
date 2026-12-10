import "@/styles/index.css";
// Before any schema runs (env.ts parses on import).
import "@/lib/zod-config";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "@/app/App";
// Validates environment variables before anything renders.
import { offlineEnabled } from "@/lib/env";
import { dropRegistry } from "@/lib/offline/accounts";
import { startOfflineSupport } from "@/lib/offline/offline-support";
import { forgetQueries } from "@/lib/offline/query-cache";
import { queryClient } from "@/lib/query-client";

if (offlineEnabled()) startOfflineSupport();
else {
  // Turned off (rollback): delete what an earlier build kept on this device.
  dropRegistry();
  void forgetQueries(queryClient);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
