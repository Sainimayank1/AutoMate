import { toast } from "sonner";

/** The app's service worker (src/sw.ts); in development the PWA plugin serves it from source. */
export const APP_WORKER = import.meta.env.DEV ? "/dev-sw.js?dev-sw" : "/sw.js";
export const APP_WORKER_TYPE: WorkerType = import.meta.env.DEV ? "module" : "classic";

let registered = false;

/**
 * Registers the worker that keeps the app shell for offline use (and shows push), and offers
 * each new version with a Reload button. It never reloads by itself: a form may hold unsaved
 * input, and anything queued is already stored on the device.
 */
export function registerAppWorker() {
  if (registered || !("serviceWorker" in navigator)) return;
  registered = true;
  const { serviceWorker } = navigator;
  const updating = !!serviceWorker.controller;
  let reloadRequested = false;

  const offer = (message: string, reload: () => void) =>
    toast(message, {
      id: "app-update",
      duration: Infinity,
      action: { label: "Reload", onClick: reload },
    });
  const offerWaiting = (worker: ServiceWorker) =>
    offer("A new version of AutoMate is ready.", () => {
      reloadRequested = true;
      worker.postMessage({ type: "SKIP_WAITING" });
    });

  serviceWorker.addEventListener("controllerchange", () => {
    if (reloadRequested) window.location.reload();
    // Another tab took the new version: this page's code is now the old one.
    else if (updating)
      offer("AutoMate was updated in another tab.", () => window.location.reload());
  });

  serviceWorker
    .register(APP_WORKER, { type: APP_WORKER_TYPE })
    .then((registration) => {
      // With no controller this is the first install, not an update.
      if (registration.waiting && serviceWorker.controller) offerWaiting(registration.waiting);
      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "installed" && serviceWorker.controller) offerWaiting(worker);
        });
      });
      // Tabs stay open for days: look for a new version whenever the app comes back into view.
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") void registration.update().catch(() => {});
      });
    })
    .catch((error: unknown) => {
      registered = false;
      console.error("Couldn't register the service worker", error);
    });
}
