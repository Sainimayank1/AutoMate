# Offline support: design

AutoMate opening and working without a connection. Plan, decisions (D1–D10) and phases: [offline-readiness-assessment.md](../offline-readiness-assessment.md). **Built so far: phase 1 (foundation)**: the app shell opens offline and a "Keep me signed in" session carries on. Pages still need the API for their data; offline reads come in phase 2, offline writes in phases 3–5.

## 1. The switch

`VITE_OFFLINE=true` (build time, `apps/web/.env`; off by default) turns it on. `offlineEnabled()` in `lib/env.ts` reads it.

| Off (default)                                                                                                          | On                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| A refresh with no answer signs out, as before                                                                          | A refresh with no answer carries a "Keep me signed in" session on offline (§2)                    |
| `/sw.js` precaches nothing and deletes the precache an earlier build left; it's registered only when push is turned on | `/sw.js` precaches the app shell (§4) and is registered at start for "Keep me signed in" sessions |
| The account registry is deleted at start (`dropRegistry`)                                                              | The account registry keeps the signed-in account (§2)                                             |

Turning it off is the rollback: rebuild without the flag. Push keeps working either way.

## 2. Session rules

- **Who may open offline:** only a session signed in with "Keep me signed in" (`AuthSession.persistent`, the API's `Session.persistent`). A session that ends with the browser never leaves anything on the device.
- **The account registry** (`lib/offline/accounts.ts`): IndexedDB database `automate-offline`, store `accounts`, through `idb`. It holds the user id, the profile (id, name, email, created; the photo link is dropped, it expires within the hour) and when the server last confirmed the session. **No token, password or other secret.** Upgrades go version by version in `upgrade`; a page holding an old version closes it when a newer one asks (`blocking`). If IndexedDB can't be opened (private windows in some browsers, storage off), the app works online only.
- **One account per device.** Every session the server issues replaces the record (`rememberAccount`), so another account signing in forgets the previous one; a session without "Keep me signed in" leaves none. Signing out, a refresh the server refuses (401), a password reset and a deleted account all end in `anonymous`, which clears the registry (`forgetAccounts`).
- **Opening without an answer** (`refreshSession` in `lib/api-client.ts`): no response, a timeout or a 502/503/504 (the host answering for an API that's down or waking up) is "no answer". With an account in the registry confirmed within the last 30 days (the refresh cookie's sliding lifetime, `OFFLINE_GRACE_MS`), the session store goes to **`offline`** with that profile and no access token. Otherwise, and on any answer from the API (401 included), it signs out as before.
- **`offline` status** (`stores/session-store.ts`, `isSignedIn`): `RequireAuth` lets it in, `RequireGuest` treats it as signed in. Requests go out without a token; with the API still unreachable they fail like any request offline ("Try again"), and an answering API gets the usual refresh-then-replay on its 401.
- **Back online:** when the connectivity store (§3) sees the API answer while the session is `offline`, `refreshSession` runs. Success makes it `authenticated` and refetches every query; a 401 signs out and clears the registry.
- **Sign-out needs the network**, as before: only the server's answer clears the httpOnly refresh cookie, so offline it shows "Couldn't sign you out" and nothing changes.

## 3. Connectivity

`stores/connectivity-store.ts`, status `online`, `offline` (the browser has no network) or `unreachable` (a network, but no answer from the API). `navigator.onLine` is never trusted alone:

- every API response reports to it (`api-client.ts` response interceptor): an answer is proof of reach; no response or a 502–504 counts as no answer;
- the browser's `offline` event is trusted; its `online` event only starts a probe;
- while `unreachable`, a probe asks `GET /health/live` (`cache: no-store`, 30 s timeout) after 5, 15, 30, then every 60 seconds; returning to the tab probes at once.

It isn't wired to TanStack Query's `onlineManager` yet: pausing queries that have nothing cached would show endless skeletons. That comes with the persisted cache in phase 2.

## 4. Service worker and app shell

- **One worker**, `apps/web/src/sw.ts`, built by `vite-plugin-pwa` (`injectManifest`) to `/sw.js`: push and notification clicks as before ([notifications.md](notifications.md)), plus Workbox precaching. Type-checked with `tsconfig.sw.json` (WebWorker lib). In `pnpm dev` it's served as `/dev-sw.js?dev-sw` (a module worker) and precaches nothing. `lib/offline/app-worker.ts` names the URL for both builds.
- **Precached:** the built JS and CSS (every route chunk, so every page opens offline), `index.html`, fonts, icons and the manifest: about 290 files, 3.7 MB before compression. Not the OCR files (`ocr/**`, about 30 MB), which the OCR worker caches on first use in its own cache. Old precaches are removed on activate.
- **Navigation:** app routes are answered with the cached `index.html`, except `/api/*` (the API and local file links when it's served on the same site). Nothing is cached at runtime: API responses, signed file links and other sites' requests never reach Cache Storage.
- **Registration** (`registerAppWorker`): at start for `authenticated` "Keep me signed in" sessions and for `offline` ones. Other sessions register it only when push is turned on, as before.
- **Updates:** a new worker waits. "A new version of AutoMate is ready." offers **Reload**, which activates it and reloads that tab. When another tab did that, "AutoMate was updated in another tab." offers the reload. It never reloads by itself: a form may hold unsaved input. It checks for an update whenever the tab comes back into view.
- **Headers:** `/sw.js` is served `Cache-Control: no-cache` (`apps/web/public/_headers` for Cloudflare Pages; `deploy/Caddyfile` for self-hosting) so updates aren't held back.
- **Persistent storage:** after a "Keep me signed in" sign-in the app asks `navigator.storage.persist()` once (Chromium decides without a prompt; Firefox may ask), so the browser doesn't evict the cache under storage pressure.

## 5. Install icons

`apps/web/public`: `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (full bleed for Android's masks) and `apple-touch-icon.png` (180 px, linked from `index.html`; iOS ignores the manifest's icons). Notifications use `icon-192.png`.

## 6. Tests

- Unit (Vitest; `fake-indexeddb` gives jsdom an IndexedDB, loaded in `src/test/setup.ts`): `lib/offline/accounts.test.ts` (who is kept, account switches, the 30-day limit, rollback), `lib/api-client.test.ts` ("offline support"), `stores/connectivity-store.test.ts` (states and probe), `lib/offline/app-worker.test.ts` (update prompt), `lib/offline/offline-support.test.ts` (session rules), `app/app.test.tsx` (opening offline).
- Browser (`e2e/offline.spec.ts`): signs up, goes offline, reloads: the shell opens on the same page, still signed in; back online, the data loads. It needs a preview of a build made with `VITE_OFFLINE=true` and skips otherwise; CI's browser job builds with the flag on.

## 7. Limits (phase 1)

- Pages show "Try again" offline: no data is kept on the device yet (phase 2).
- No offline writes (phases 3–5) and no connection indicator in the header (phase 7).
- iPhone: a session survives a reload only when the API is on the same site as the app (the Pages proxy or one shared domain, `security.md` §4); otherwise Safari drops the refresh cookie and there is no "Keep me signed in" to carry on.
- The registry keeps the profile's email in plain form. Browser storage isn't encrypted; anyone with the unlocked device and its browser profile can read it, as they could open the signed-in app.
