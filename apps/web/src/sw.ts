/// <reference lib="webworker" />
/**
 * AutoMate's service worker. Keeps the app shell so the app opens without a connection (when the
 * build turns offline support on), and shows Web Push notifications. It never handles API
 * requests: no account data is ever put in Cache Storage (docs/architecture/offline.md).
 */
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";

declare const self: ServiceWorkerGlobalScope;

// The build fills this with the app's static files when VITE_OFFLINE is on; otherwise it's empty.
const shell = self.__WB_MANIFEST;

if (shell.length) {
  precacheAndRoute(shell);
  cleanupOutdatedCaches();
  // Every app URL opens from the cached shell; the API (and the files it serves) never does.
  registerRoute(
    new NavigationRoute(createHandlerBoundToURL("/index.html"), { denylist: [/^\/api\//] }),
  );
} else {
  // Offline support turned off: remove a shell an earlier build kept.
  self.addEventListener("activate", (event) =>
    event.waitUntil(
      caches
        .keys()
        .then((names) =>
          Promise.all(
            names
              .filter((name) => name.startsWith("workbox-precache"))
              .map((name) => caches.delete(name)),
          ),
        ),
    ),
  );
}

// The page's "Reload" button: take over now instead of waiting for every tab to close.
self.addEventListener("message", (event) => {
  if ((event.data as { type?: string } | null)?.type === "SKIP_WAITING") void self.skipWaiting();
});

self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data: { title?: string; body?: string; tag?: string; href?: string };
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "AutoMate", {
      body: data.body || undefined,
      tag: data.tag,
      // PNG: notification areas don't draw SVG icons.
      icon: "/icon-192.png",
      badge: "/favicon.svg",
      data: { href: data.href || "/notifications" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = (event.notification.data as { href?: string } | null)?.href || "/notifications";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows[0];
      if (open) {
        await open.navigate(href).catch(() => undefined);
        return open.focus();
      }
      return self.clients.openWindow(href);
    })(),
  );
});
