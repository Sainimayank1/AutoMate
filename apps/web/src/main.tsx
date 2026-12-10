import "@/styles/index.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "@/app/App";
// Validates environment variables before anything renders.
import { offlineEnabled } from "@/lib/env";
import { dropRegistry } from "@/lib/offline/accounts";
import { startOfflineSupport } from "@/lib/offline/offline-support";

if (offlineEnabled()) startOfflineSupport();
else dropRegistry();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
