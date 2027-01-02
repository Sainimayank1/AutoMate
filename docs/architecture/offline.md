# Offline support: design

AutoMate opening and working without a connection. Plan, decisions (D1–D10) and phases: [offline-readiness-assessment.md](../offline-readiness-assessment.md). **Built: phases 1–9**, behind `VITE_OFFLINE` (§1). The app shell opens offline and a "Keep me signed in" session carries on (§2–§4); pages open from data kept on the device, and five lists filter offline (§5); changes wait on the device and sync once the API answers (§6–§8), with conflicts reviewed by the person; the header and the Sync centre say where things stand (§8). What's tested is in §10, the limits in §11, and storage, browsers, troubleshooting and deployment in §12–§15. The person's guide: [guides/offline.md](../guides/offline.md).

## 1. The switch

`VITE_OFFLINE=true` (build time, `apps/web/.env`; off by default) turns it on. `offlineEnabled()` in `lib/env.ts` reads it.

| Off (default)                                                                                                          | On                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| A refresh with no answer signs out, as before                                                                          | A refresh with no answer carries a "Keep me signed in" session on offline (§2)                    |
| `/sw.js` precaches nothing and deletes the precache an earlier build left; it's registered only when push is turned on | `/sw.js` precaches the app shell (§4) and is registered at start for "Keep me signed in" sessions |
| The account registry is deleted at start (`dropRegistry`)                                                              | The account registry keeps the signed-in account (§2)                                             |
| Kept queries are deleted at start (`forgetQueries`)                                                                    | Queries are kept per account and restored offline (§5)                                            |
| Query defaults as in `lib/query-client.ts`                                                                             | Offline-aware query defaults (§5)                                                                 |

Turning it off is the rollback: rebuild without the flag. Push keeps working either way.

## 2. Session rules

- **Who may open offline:** only a session signed in with "Keep me signed in" (`AuthSession.persistent`, the API's `Session.persistent`). A session that ends with the browser never leaves anything on the device.
- **The account registry** (`lib/offline/accounts.ts`): IndexedDB database `automate-offline`, store `accounts`, through `idb`. It holds the user id, the profile (id, name, email, created; the photo link is dropped, it expires within the hour) and when the server last confirmed the session. **No token, password or other secret.** Upgrades go version by version in `upgrade`; a page holding an old version closes it when a newer one asks (`blocking`). If IndexedDB can't be opened (private windows in some browsers, storage off), the app works online only.
- **One account per device.** Every session the server issues replaces the record (`rememberAccount`), so another account signing in forgets the previous one; a session without "Keep me signed in" leaves none. Signing out, a refresh the server refuses (401), a password reset and a deleted account all end in `anonymous`, which clears the registry (`forgetAccounts`).
- **Opening without an answer** (`refreshSession` in `lib/api-client.ts`): no response, a timeout or a 502/503/504 (the host answering for an API that's down or waking up) is "no answer". With an account in the registry confirmed within the last 30 days (the refresh cookie's sliding lifetime, `OFFLINE_GRACE_MS`), the session store goes to **`offline`** with that profile and no access token. Otherwise, and on any answer from the API (401 included), it signs out as before.
- **`offline` status** (`stores/session-store.ts`, `isSignedIn`): `RequireAuth` lets it in, `RequireGuest` treats it as signed in. Requests go out without a token; with the API still unreachable they fail like any request offline ("Try again"), and an answering API gets the usual refresh-then-replay on its 401.
- **Back online:** when the connectivity store (§3) sees the API answer while the session is `offline`, `refreshSession` runs. Success makes it `authenticated`, and `onlineManager` refetches what's on screen (§5); a 401 signs out and clears the registry.
- **Sign-out needs the network**, as before: only the server's answer clears the httpOnly refresh cookie, so offline it shows "Couldn't sign you out" and nothing changes.

## 3. Connectivity

`stores/connectivity-store.ts`, status `online`, `offline` (the browser has no network) or `unreachable` (a network, but no answer from the API). `navigator.onLine` is never trusted alone:

- every API response reports to it (`api-client.ts` response interceptor): an answer is proof of reach; no response or a 502–504 counts as no answer;
- the browser's `offline` event is trusted; its `online` event only starts a probe;
- while `unreachable`, a probe asks `GET /health/live` (`cache: no-store`, 30 s timeout) after 5, 15, 30, then every 60 seconds; returning to the tab probes at once.

TanStack Query's `onlineManager` follows it (§5): `online` is online; `offline` and `unreachable` are not.

## 4. Service worker and app shell

- **One worker**, `apps/web/src/sw.ts`, built by `vite-plugin-pwa` (`injectManifest`) to `/sw.js`: push and notification clicks as before ([notifications.md](notifications.md)), plus Workbox precaching. Type-checked with `tsconfig.sw.json` (WebWorker lib). In `pnpm dev` it's served as `/dev-sw.js?dev-sw` (a module worker) and precaches nothing. `lib/offline/app-worker.ts` names the URL for both builds.
- **Precached:** the built JS and CSS (every route chunk, so every page opens offline), `index.html`, fonts, icons and the manifest: about 290 files, 3.7 MB before compression. Not the OCR files (`ocr/**`, about 30 MB), which the OCR worker caches on first use in its own cache. Old precaches are removed on activate.
- **Navigation:** app routes are answered with the cached `index.html`, except `/api/*` (the API and local file links when it's served on the same site). Nothing is cached at runtime: API responses, signed file links and other sites' requests never reach Cache Storage.
- **Registration** (`registerAppWorker`): at start for `authenticated` "Keep me signed in" sessions and for `offline` ones. Other sessions register it only when push is turned on, as before.
- **Updates:** a new worker waits. "A new version of AutoMate is ready." offers **Reload**, which activates it and reloads that tab. When another tab did that, "AutoMate was updated in another tab." offers the reload. It never reloads by itself: a form may hold unsaved input. It checks for an update whenever the tab comes back into view.
- **Headers:** `/sw.js` is served `Cache-Control: no-cache` (`apps/web/public/_headers` for Cloudflare Pages; `deploy/Caddyfile` for self-hosting) so updates aren't held back.
- **Persistent storage:** after a "Keep me signed in" sign-in the app asks `navigator.storage.persist()` once (Chromium decides without a prompt; Firefox may ask), so the browser doesn't evict the cache under storage pressure.

## 5. Offline reads

**What's kept.** `lib/offline/query-cache.ts`. Each query a page fetches goes into the signed-in account's own IndexedDB database, `automate-offline:<userId>`, store `queries`. It goes through TanStack's per-query persister (`experimental_createQueryPersister` from `@tanstack/query-persist-client-core`). The package is pinned to the exact `@tanstack/react-query` version, so there's one query core; upgrade the two together. Values are JSON strings. `CACHE_VERSION` (the buster) is bumped only when kept data would break a new build. Copies older than 30 days (`OFFLINE_GRACE_MS`) are dropped. There's one database per account, so nothing has to be filtered by user, and deleting it removes everything.

**The allowlist** (`keptOffline`), by query-key prefix:

- **Kept:** `vehicles`, `dashboard`, `fuel`, `fuel-stations`, `expenses`, `expense-categories`, `maintenance`, `documents`, `trips`, `diagnostics`, `notifications`, `reminders`, `attachments` (the lists, not files), `settings/preferences` and `offline-copy` (the full copies below).
- **Never kept:**
  - signed file links (`documents/link`, `attachment-link`: they expire within the hour);
  - the fault code library (it's in the app's files);
  - searches and geocoding;
  - fuel locations and station candidates;
  - devices (`settings/sessions`);
  - push state;
  - vehicle transfers.

  The calendar feed token is never in the query cache. A new query key stays online-only until it's listed here.

**Who it's kept for.** Only "Keep me signed in" sessions (`keepQueriesFor` on `authenticated` with `persistent`, and on `offline`). It's one account per device, so signing in as someone else deletes the previous account's database. Any session that isn't kept, and `anonymous` (signing out, a refused refresh, a deleted account), calls `forgetQueries`. That deletes every `automate-offline:*` database and turns off writing, so an answer that arrives late can't bring it back. When the flag is off, the start-up deletes them as well (rollback).

**Query defaults** (`configureOfflineQueries`, only with the flag):

- `networkMode: "offlineFirst"`: the query function runs even offline, because that's where a kept copy is restored.
- `retry` happens only online (`shouldRetryQuery`). Offline, a query with nothing kept fails at once and the page shows its `ErrorState` instead of a skeleton.
- `onlineManager` follows the connectivity store (§3), not `navigator.onLine`. Reconnecting refetches what's on screen.
- Mutations get `networkMode: "always"`, so writes stay online-only and fail at once, as before, until phase 4.
- The background-refetch toast fires only online. Offline, the freshness line says it.

**How a page gets its data:**

- **Restore:** lazy. A page that asks for a query that isn't in memory gets the kept copy, and the server is asked right after, however fresh the copy looks, as a reload always did.
- **Offline refresh:** a refresh of data already on screen waits for the connection instead of failing, so pages keep showing it.
- **Manual updates:** a write's answer put straight into the cache (`setQueryData`) is kept too.
- **Gone on the server:** a 404 (or 400) for a query that has data drops it from the screen and from the device. The pages then say "not found", as for a vehicle transferred to another account.

**Pages:**

- **The convention:** pages show `ErrorState` only when there's no data (`isError && !data`), so kept data stays on screen through a failed refresh.
- **"Not available offline":** `ErrorState` says this when the error is a no-answer error and the API isn't reachable, and the page loads by itself when it is. Detail and edit pages in Trips and Maintenance say "not found" only on a 404 or 400 (`isNotFound`). Before, any failure read as "not found".
- **Freshness line:** `OfflineNotice` in the app shell reads "Offline · updated <time>" or "Can't reach AutoMate · updated <time>". The time is the oldest update among the queries on screen.
- **Details from lists:** detail hooks seed from a cached list row while not online (`seedOffline`, with the list's date), so a record seen in a list opens offline. That covers vehicles, fill-ups, maintenance schedules, service records, workshops, trips, trip plans and documents. Expense details are left out, because their shape differs from the list rows. Online, the hooks work as before.

**Warm-up** (`PrepareOffline` in the app shell, loaded lazily). After a "Keep me signed in" sign-in, and at most once a day while online, it fetches what the core screens and forms need:

- vehicles (active and archived);
- expense and trip categories;
- the notification summary;
- preferences;
- the documents summary (every vehicle's, as the vault opens);
- for each active vehicle: its fill-ups, fuel summary, maintenance overview (as the schedules page asks for it, and for the overview page's first period, `OVERVIEW_PERIOD`), expense summary and monthly trend, and the trips overview for its first period (`TRIP_OVERVIEW_PERIOD`);
- the full copies for offline filters: expenses, trips and documents (the account's), and fill-ups and service records (each active vehicle's).

Each request uses the page hook's own `queryOptions` (`vehiclesQuery`, `fuelEntriesQuery`, …), so the keys can't drift from the pages. `refreshKept` asks the server even when a copy is kept. The last run is stored in the account's database (`meta-warm-up`).

**Then every other page's first view** (`otherPages`), so a page never opened online still opens offline: the fleet analytics, the inbox and open reminders, the workshops (and their counts), and for the account and each vehicle the recurring payments, upcoming payments and loans, trip costs, trip analytics and upcoming plans; for each vehicle also its budgets, insights, ownership cost, station summary, schedules, parts, inspections, maintenance analytics and planner, and its saved scans and fault codes. Each uses the page hook's key and service call. They go one at a time, a second apart (at most 60 a minute, half the API's limit per client, so the person browsing isn't refused), after `meta-warm-up` is written, and stop when the account changes or the API stops answering; what's left waits for the next day's run. About 15 requests, plus 25 per vehicle. Not kept, on purpose: the fill-up locations map (where you were) and the signed-in devices.

**Offline filters (2b).** Fuel entries, expenses, service records, trips and documents filter offline:

- **The full copy.** `lib/offline/local-lists.ts`: every page of the list with no filters (`offline-copy/<list>[/<vehicleId>]`), fetched by the warm-up and kept like any query. A list longer than 2,000 rows is kept as incomplete and never filtered offline, because a partial answer would mislead.
- **The rules** are in `@automate/shared` (`common/list-filters.ts`): the same filters, order and paging as the API, plus the trip and service record summaries. Document states are worked out again for today in the account's time zone. Fuel's API filters with the same function; the other four filter in the database, and `apps/api/test/list-filters.e2e-spec.ts` checks every rule against the API on the same records. **A change to one of these lists' filters or order on the server needs the same change there.**
- **Which answer shows.** Each list hook (and the two summaries) carries `meta.offline`. Offline, a view that has its own kept copy shows that copy, exactly as it was seen. A view that has none is worked out from the full copy and dated like the copy. Neither is ever stored as the server's answer. Back online, the view is fetched as usual.

**Not encrypted.** IndexedDB isn't encrypted by the app. Anyone with the unlocked device and its browser profile can read the kept data, as they could open the signed-in app. No token, password or file link is kept.

## 6. Offline writes: the API side (phase 3)

The API takes writes replayed from a device that was offline. The web doesn't queue writes yet (phases 4–5). Rules and headers: [api-conventions.md §8](api-conventions.md#8-offline-capable-writes).

- **Sent twice, saved once.** A create carries a client id; sent again, it returns the record it made, only under the same account and the same vehicle or trip. Documents now take one too.
- **Deleted stays deleted.** Delete triggers on the tables the web can create in (13, plus custom expense categories, recurring payments, budgets, loans with their rate changes and bank balances since the "every area" change) keep each deleted record's id in `sync_tombstones`, cascades included (a vehicle's records go with it). A create replayed with one of those ids gets 410 instead of bringing the record back. The ids are forgotten after 90 days (the storage sweep) and with the account.
- **No silent overwrite.** An edit or delete sent with `If-Match` (the `updatedAt` the device saw) gets 412 when the record changed since, and nothing is written. The device then shows both versions (phase 6).
- **Old builds stop writing.** The web sends its build time (`X-AutoMate-Client`). `MIN_WEB_CLIENT` makes the API answer older builds with 426.
- **Traceable.** A queued write's id (`X-AutoMate-Op`) is logged with the request.

Ownership checks are unchanged: every write still finds its record by id and account, and an id from another account is 404 or 409 without its data.

## 7. Offline writes: the queue and the sync engine (phase 4)

The engine that keeps changes on the device and sends them later. The forms that use it are in §8; its screens for failures and conflicts come in phases 6–7.

- **Saving** (`requestOrQueue` in `lib/offline/save.ts`, which pages load; the engine loads apart). Online first (D2): the change is sent at once, and the server's own errors (field errors, a duplicate plate) come straight back to the form as before. It is kept on the device only when the API doesn't answer (no response, timeout, 502–504), the device is offline, or an earlier change it follows is still queued. Storing it can fail (quota, blocked storage); then the call rejects and the form must not say "saved". Without "Keep me signed in", or with offline support off, it's a plain request.
- **The queue** (`lib/offline/outbox.ts`): its own IndexedDB database per account, `automate-outbox:<userId>`, apart from the kept queries. Ending a session deletes those, never this. Only the signed-in account's queue is opened, so one account's changes are never sent with another's token. Each change records its request, the record's version as last seen (`If-Match`), the queued creates it needs, its status, attempts and last error. The last 50 sent are listed.
- **Merging** keeps the queue short, only with changes never sent (once sent, the server may already have one): an edit joins the create or edit before it (keeping the first edit's base), a delete replaces an edit, and deleting a create never sent drops it with everything queued on it.
- **Sending** (`syncNow`): oldest first, one tab at a time (Web Lock `automate:sync:<userId>`; other tabs hear of changes over a `BroadcastChannel`). Requests go through `apiClient` with `X-AutoMate-Op` and `If-Match`. A change that fails or conflicts holds back only the changes that need it ("blocked") and later changes to the same record; the rest carry on. No answer stops the run. After changes go through, every query is refreshed so the server's figures replace the queued ones.
- **Answers:**

  | Answer                              | Then                                                                  |
  | ----------------------------------- | --------------------------------------------------------------------- |
  | 2xx, or 404 to a delete             | Done: off the queue                                                   |
  | No answer, 502–504                  | Retried after 2 s × 2ⁿ (at most 5 min, random within that), no limit  |
  | 429                                 | Retried after `Retry-After`, or the same backoff                      |
  | Other 5xx                           | Retried the same way, 8 times, then failed                            |
  | 401 (after the token refresh), 426  | Everything paused until signed in again, or until a newer build loads |
  | 400, 403, 409, 413, 404 to a create | Failed, with the server's field errors                                |
  | 404 to an edit, 410                 | Conflict: deleted on the server                                       |
  | 412                                 | The record is read and compared field by field (below)                |

- **After a 412** (`lib/offline/resolve-change.ts`, pure): if every field the edit sets already has that value on the server, it's done (an earlier answer was lost). If the server changed none of those fields (a side effect such as the odometer), it's sent once more on the server's version. Otherwise it's a conflict naming the fields, with the server's record kept for the person. A delete conflicts when any field it saw changed. Amounts, times in any offset, blanks and sets of ids compare the way the API reads them.
- **Creates older than 90 days** (the time the server remembers deleted ids) are held as failed until the person confirms them, so a replay can't bring back a record deleted since.
- **When it runs** (`startSync`, loaded apart from the start-up chunk): at start and whenever a session is restored (skipping the backoff: someone just signed in), when the API answers again (skipping the backoff at most every 30 seconds, so a connection that answers the health check while dropping requests can't loop), when the page comes back into view, every minute while changes wait, and when another tab queues one. A change cut short by a reload is sent again (safe: client ids and `If-Match`). The app is never reloaded for the queue.
- **State for the screens** (`stores/sync-store.ts`): counts waiting, blocked, failed and in conflict; whether it's sending or paused (and why); the last successful sync.

## 8. Offline writes: the forms (phase 5)

The D3 scope saves on the device when the API doesn't answer: fill-ups, expenses, service records, trips and their costs (create, edit, delete), vehicles (create, edit, archive), document details, and a fault code scan's save.

- **Services, not pages, decide.** Each in-scope service call goes through `saveCreate`, `saveEdit`, `saveDelete` or `saveAction` (`lib/offline/save.ts`), which build the change for `requestOrQueue`: the entity, the URL, the label shown in "Waiting to sync" ("Fill-up · 07/12/2026", the expense's title), and the records it needs (its vehicle, its trip). Everything else stays online only.
- **Client ids.** A create carries an id made on the device: the forms that made one already keep it, the fill-up form, the vehicle wizard and the document form now make one too, and `saveCreate` adds one otherwise. A retried or replayed create then returns the same record (§6).
- **Versions.** An edit sends the record's `updatedAt` as last seen (from the query cache, the page's own copy) and the values of the fields it sets; a delete sends the values of every editable field (the update schema's). The engine sends `If-Match` from them and compares field by field after a 412 (§7). A trip cost is read back at `/trip-costs/:id`.
- **What the person sees.** A hook's mutation resolves `null` when the change waits on the device. Its success step then says "Saved on this device. It will sync when you're back online." (or "Deleted on this device…") instead of "saved", and skips what needs the server's record (refreshing the lists, making a new vehicle the active one). A form that would open the new record goes to its list instead.
- **"Waiting to sync"** (`components/common/waiting-to-sync.tsx`): a card above the fill-ups, expenses, service history, trips, documents, garage and saved scans, listing that list's changes with what they are (new, edited, deleted, archived) and their state (waiting, held back, couldn't sync, changed elsewhere). It reads the queue itself (a query kept out of the cache, refreshed after every save and sync) and is never merged into the list or its totals, which stay the server's figures.
- **Quick actions offline:** the add forms in D3 stay available; the others (a reminder) show "Needs a connection" instead of a link, in the quick-add sheet, the header's "+" menu and search. Without "Keep me signed in" nothing can wait on the device, so every one needs the connection.
- **Signing out with changes waiting** asks first: "3 changes haven't synced", with "Sync now" (sends them, then signs out once none is left) and "Sign out and delete them". The queue is deleted only after the server confirms the sign-out, so a failed sign-out loses nothing. "Sign out everywhere" keeps them for the next sign-in.
- **Backup restore stays online only:** attaching restored files to a document uses its own plain request.

### Conflicts, fixes and files (phase 6)

- **Review** (`components/common/review-change.tsx`, from the "Review" button on a row of "Waiting to sync" that couldn't sync or changed elsewhere). The actions are in `lib/offline/queue-actions.ts`:
  - **Changed on another device** (an edit): each field both sides changed, "On this device" beside "On the server". **Keep mine** sends again only the fields this device changed, on the server's latest version, so the server's other changes stay. **Keep the server's** drops the change. A conflict without fields (412 twice in a row: it's being edited right now) offers the same.
  - **Changed after you deleted it here:** **Delete anyway** sends the delete again on the server's version; **Keep it** drops the delete.
  - **Deleted on another device:** the change can only be discarded.
  - **Couldn't sync:** the server's message. When it names fields the change sets (an odometer reading lower than the last, a plate already in the garage), they're shown to correct, and **Save and sync** sends the change again with them (numbers stay numbers). Otherwise **Try again** (or **Send it**, for a create held after 90 days).
  - **Discard** always asks a second time, naming the changes that need this one (a vehicle's queued fill-ups): they're only on this device, and go with it.
- **Files** wait on the device when their upload gets no answer: receipts and the other record attachments (the photos panel queues them under its record and lists them there), and a document's files (the form keeps them, "Uploads when you're back online", and queues them when the document is saved, after it). The bytes are kept in the account's queue database (`files`, as an `ArrayBuffer`), already downscaled as online. The engine sends them in steps: a slot, the bytes straight to storage, then confirm, which is safe to repeat; once the bytes are in, a later try only confirms. A document's file then joins its set (read, then `PATCH fileIds` with `If-Match`, read again once on 412). A file the browser has let go fails with "The file is no longer on this device. Add it again."; a document deleted meanwhile fails with that reason.

### The header and the Sync centre (phase 7)

- **Header indicator** (`components/layout/sync-indicator.tsx`): one short line on this device's changes, most urgent first: "Update to sync", "Sign in to sync", "2 to review", "Offline · 3 waiting" (or "Can't reach AutoMate"), "Syncing", "3 waiting". It opens the Sync centre, and says nothing when everything has synced and the API answers. Phones show its icon; the label stays for screen readers. The wording comes from `syncHeadline` in `stores/sync-store.ts`, shared with the Sync centre.
- **Sync centre** (`/settings/sync`, `features/settings/sync-route.tsx`; also from the account menu): the status in a sentence, when the last change synced, when the offline copies were last updated, the storage the site uses and whether the browser may clear it, "Sync now" (needs the connection; "Reload to update" when the API asks for a newer build), every change waiting or needing the person ("Waiting to sync" for all records, with Review), and the last 10 synced. It reads the device only, under the queue's query key, so every save and sync refreshes it.
- **"As of" on server figures:** the dashboard and analytics are worked out by the server, so while changes wait here they say "As of 10/12/2026, 5:16 PM, before 2 changes saved on this device", linking to the Sync centre (`components/common/figures-as-of.tsx`).
- **Another account's changes:** signing in on a device where another account left changes shows a notice (and the Sync centre keeps it): they sync when that account signs in here again. Only the number of such accounts is read (`waitingElsewhere`), never their changes; it needs `indexedDB.databases()` (Firefox 126 and later), and says nothing without it.
- **iPhone and iPad:** until added to the home screen, Safari may clear a site's storage after 7 days without a visit. The dashboard and the Sync centre say so once, with how to add it, until dismissed (`components/common/install-hint.tsx`).

### Storage limits and the CSP (phase 8)

- **A change the device can't keep** (out of space, storage refused) isn't called saved: the form stays open with its values and says why ("This device is out of space, so this wasn't saved…"). It's a 507 from `save.ts`, never "no answer", so nothing takes it for the server being away. The kept query copies already give way silently: a failed write costs offline data, never the page.
- **Files waiting on the device stop at 100 MB per account** (`FILES_CAP_BYTES`); the next one is refused with the reason until some have uploaded.
- **Nearly full:** above 80 % of what the browser lets the site keep, the first save kept on the device says so once per page, and the Sync centre's storage row turns to a warning.
- **Content-Security-Policy** for the whole web app, in the built `index.html` ([security.md](security.md)).
- **Measured:** writing the largest kept query (a 2,000-row list copy, 1.9 MB) costs about 8 ms of main-thread work in desktop Chromium (its serialisation; the commit, 20–25 ms, is off the main thread; the slowest cold run took 94 ms in all). It happens once per fetch of that list and at the daily warm-up, so it's left as it is. The start-up chunk is 899 kB (279 kB gzip).
- **No Background Sync:** it only wakes an open AutoMate window, which already hears the connection come back (the `online` event and the probe); with no window open it could do nothing, as the worker holds no token (D9).

### Reminders, schedules, inspections and the inbox (phase 8b)

- **Schedules and inspections** (create, edit, delete) and **reminders** (create, edit, delete, done, reopen) save on the device like the phase 5 records, with `If-Match` on their edits and deletes (api-conventions.md §8). Pausing and resuming a schedule waits too; pausing twice changes nothing, so it needs no version. "Waiting to sync" shows above the schedules, inspections and reminders. The "Reminder" quick action now works offline, so every quick action does for a session kept on the device.
- **A reminder's done names its date** (the due date the page showed). Replayed after it went through, a repeating reminder isn't moved again. A version check wouldn't do here: the engine counts an action refused with 412 as applied, so a done refused because the reminder was edited elsewhere would be dropped without a word.
- **The inbox:** marking read or unread, snoozing and dismissing wait on the device. Marking read does so quietly (no toast), as it happens on every open. A notification gone from the server by the time they sync (the reminder was done, the record fixed) counts as done (`goneIsDone`), not as a failure. "Mark all as read" waits too (below).
- **What a row says:** a change can name what it does (`verb`: "Marked done", "Snoozed", "Dismissed", "Paused"), shown in "Waiting to sync" and "Recently synced" instead of "New", "Edited"… Queued on a record that's still a create waiting here (pausing a schedule added offline), an action runs after that create.

### Every other area

Everything else that writes a record saves on the device the same way, with the same helpers, toasts and "Waiting to sync" cards:

- **Expenses:** budgets, recurring payments (add, edit, delete, pause, resume, cancel; pay, skip, postpone and "back on schedule" on a due date), loans with their rate changes, extra payments and bank balances (the What if tab needs the connection), custom categories, refunds, and the transactions page's bulk delete and bulk move. Cards above the recurring, budgets and categories pages.
- **Maintenance:** workshops (add, edit, archive, restore, delete), parts (add, edit, inspect, replace, mark removed, delete) and a template's schedules (added together). Cards above the parts and workshops pages.
- **Trips:** plans (add, edit, itinerary, cancel, restore, delete, mark done), trip types (add, rename, archive), bulk delete and move, linking and unlinking a fill-up, removing a file. A card above the planner.
- **The rest:** restoring and deleting a vehicle, a scan's notes and its delete, "Mark all as read", removing any file (an attachment, a vehicle photo, the profile photo), dashboard dismissals and layout, removing a fill-up's station and renaming a station.
- **Settings:** the profile name and every preference (theme, region and units, default vehicle, fill-up locations, notification switches, reminder timing, quiet hours, the daily email). The page shows the change at once. Changes queued one after another merge into one, inside each group too (`mergeGroups`: two switches in "notifications" both go), and the latest wins over other devices. Online, only the changed field is sent.
- **On the server:** creates take a client id and return what they made when sent again (budgets, recurring payments, loans, rate changes, custom categories, refunds, trip types, a part's inspection, a template's schedules by the first one's id). Edits and deletes of budgets, recurring payments, loans, categories, workshops, parts and plans take `If-Match`. Actions are safe to repeat: paying a paid due date returns it, cancelling a cancelled schedule or plan changes nothing, a plan marked done returns its trip, a part already removed on that date is left as it is, and a bulk trip delete counts trips deleted already as done.
- **Still online only, by nature:** signing in and out, password and email changes, account deletion and device sign-out, backup, restore and exports, CSV imports, vehicle transfers, new photos for the profile, map tiles, routing and place search (so a plan's new route and a fill-up's station candidates), the calendar feed link, push sign-up and the OCR model's first download. Each says it needs the connection.

## 9. Install icons

`apps/web/public`: `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (full bleed for Android's masks) and `apple-touch-icon.png` (180 px, linked from `index.html`; iOS ignores the manifest's icons). Notifications use `icon-192.png`.

## 10. Tests

- Unit (Vitest; `fake-indexeddb` gives jsdom an IndexedDB, loaded in `src/test/setup.ts`): `lib/offline/accounts.test.ts` (who is kept, account switches, the 30-day limit, rollback), `lib/api-client.test.ts` ("offline support"), `stores/connectivity-store.test.ts` (states and probe), `lib/offline/app-worker.test.ts` (update prompt), `lib/offline/offline-support.test.ts` (session rules), `app/app.test.tsx` (opening offline).
- Unit, offline reads:
  - `lib/offline/query-cache.test.ts`: the allowlist, restoring after a reload, account switches and the end of a session, refreshing after a restore, offline refreshes waiting, dropping a copy on 404, and the query defaults;
  - `lib/offline/offline-reads.test.tsx`: a page seen before opens offline with its date; one never opened says "Not available offline"; a trip offline isn't "not found"; the warm-up;
  - `lib/offline/seed.test.ts`: details from lists.
- Offline filters:
  - `lib/offline/query-cache.test.ts` ("filtering offline from a list's full copy"): an answer from the copy, dated like it; a kept view wins; nothing from a copy cut short or online;
  - `lib/offline/offline-reads.test.tsx`: a trip search never made online, answered from the warm-up's copy;
  - `apps/api/test/list-filters.e2e-spec.ts`: the shared rules against the API, list by list, with summaries, a page and `%`/`_` searches.
- Browser (`e2e/offline.spec.ts`), five tests (they wait on the device's state with `until`: `waitForFunction` takes an async check's pending promise as true and doesn't wait):
  - Signs up, goes offline and reloads: the shell opens on the same page, still signed in and dated. Back online, the session is confirmed and the page is live.
  - A garage seen online shows its vehicle offline after a reload. A view never opened and not warmed up (a workshops search) says "Not available offline" and loads once back online.
  - After the warm-up and its other pages, eight pages never opened online (reminders, workshops, planner, budgets, recurring, trip costs, saved scans, analytics) open offline with nothing missing.
  - After the warm-up, expenses filtered by source offline show the fill-up's expense, or "No expenses match these filters".
  - A fill-up saved offline: "Saved on this device", listed under "Waiting to sync", still there after a reload, then sent once back online and shown in the history.

  They need a preview of a build made with `VITE_OFFLINE=true` and skips otherwise; CI's browser job builds with the flag on.

- Offline writes, the queue and engine (unit): `lib/offline/outbox.test.ts` (order and dependencies, kept across a reload, every merge rule, never merging into a sent change, the recent list); `lib/offline/sync-engine.test.ts` (online first, queued without an answer and sent later with the same operation id, queued behind an earlier change, kept when the session ends, order and `If-Match`, blocking only what depends on a refused change, backoff and its reset, pauses, a stale create, deletes and tombstones, the three 412 outcomes, every answer class, reconnect and sign-in triggers); `lib/offline/resolve-change.test.ts`.
- Offline writes, the forms (unit): `lib/offline/offline-writes.test.tsx` (ids made for creates, an edit's and a delete's version and fields, every offline record's editable fields, the sign-out dialog: delete after signing out, kept when signing out fails, sync first, and quick actions offline); `features/fuel/fuel.test.tsx` (a fill-up with no answer: the form's id, the toast, the list, and "Waiting to sync").
- Conflicts and files (unit): `lib/offline/conflicts-and-files.test.tsx` (a receipt's three steps and the file let go after; confirm only once the bytes are in; a document's file after its queued create, joined on the version read; a file the browser dropped; keep mine with only this device's fields on the server's version; a fix's numbers; discard with what needs it; the review dialog for a conflict and for a discard; the photos panel offline); `lib/offline/outbox.test.ts` (a version 1 queue kept through the upgrade, and files).
- Header and Sync centre (unit): `lib/offline/sync-centre.test.tsx` (what the header says, in order; the header's link to the Sync centre, which lists what waits and what synced, and "Sync now"; offline, with another account's changes counted but not shown; other accounts counted, empty queues not; the "as of" line; the install hint dismissed for good).
- Storage limits (unit): `lib/offline/storage-limits.test.ts` (a change the device can't keep isn't queued and the form gets why; files stop at 100 MB; the nearly-full warning once).
- Browser, CSP: `e2e/security.spec.ts` visits the main pages, uploads a file and opens its preview, and fails on any violation the browser reports. The browser tests pass page code as functions, never strings, which the CSP would refuse.
- Browser, header and Sync centre: the offline fill-up test in `e2e/offline.spec.ts` follows the header's "Offline · 1 waiting" to the Sync centre, then sees it synced there.
- Browser, conflicts and files: `e2e/offline.spec.ts` adds a receipt added offline (uploaded once back online and listed) and a document saved offline with a file (created, then the file joins it).
- Offline writes, API side: `apps/api/test/offline-sync.e2e-spec.ts`: creates sent again (vehicle, fill-up, document; another vehicle or account is 409 with nothing of theirs), 410 after a delete and after a vehicle's cascade, `If-Match` (as seen, changed since, absent, malformed, another account's record), a delete sent again, 426 before sign-in, and the 90-day and account-deletion clean-up; and every other area: budgets, recurring payments, loans, rate changes, categories, workshops, parts, plans, trip types and refunds made once when sent twice, their versions, 410 after a delete, a due date paid twice, a schedule or plan cancelled twice, a plan marked done twice and a bulk trip delete sent twice. `src/config/logger.config.spec.ts`: the logged operation id.
- Every other area, browser: `e2e/offline-everywhere.spec.ts` (desktop) goes offline and, through the pages, restores a vehicle, adds a budget, a category, a workshop, a trip type and a plan, and changes the theme, the daily email and the profile name. Each says "Saved on this device", all wait in the Sync centre, and back online each is on the server once. Unit: `outbox.test.ts` (settings merged inside each group).

- Phase 9, the regression (`e2e/offline-regression.spec.ts`; the core scenario on desktop and phone, the rest on desktop):
  - **The brief's 17 steps:** online, the warm-up, then offline: a reload, every module's first page with nothing missing (no "Not available offline", no endless loading), a fill-up, an expense, a service record and a trip added, an expense edited and another deleted; the tab closed and opened again (six waiting, in the header and the Sync centre); back online, everything syncs; on the server each record is there once, as made.
  - **Failures while syncing:** a 500, an answer lost after the server saved the record (aborted after `route.fetch`) and a 429 in a row: both expenses end up on the server once each.
  - **A reload, and a closed tab, while a change is being sent** (the server has it, the answer never comes): sent again once, never twice.
  - **Two devices:** one edits offline, the other online, the same record. Back online the first shows "1 to review" with only the field both changed; **Keep mine** sends that field alone, so the other device's other change stays.
  - **Switching accounts:** a change waits for Arjun; he signs out everywhere; Priya signs in, is told of it, and nothing of his is sent as her; Arjun signs back in and it syncs, once, into his account only.
- **Where each failure in the brief is tested:**

  | Failure                                    | Tests                                                                                                                                                             |
  | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Network lost during a save                 | `sync-engine.test.ts` (queued without an answer); browser: every offline save                                                                                     |
  | Network lost during sync                   | `sync-engine.test.ts` (stops at no answer); browser: the answer lost after the server saved it                                                                    |
  | API timeout                                | Requests time out after 15 s (`api-client.ts`) and count as no answer: `outcomeOf` in `sync-engine.test.ts`                                                       |
  | API 500, 429                               | `sync-engine.test.ts` (`outcomeOf`, backoff); browser: failures while syncing                                                                                     |
  | Session expired                            | `sync-engine.test.ts` (pauses on 401); `accounts.test.ts` (the 30-day limit); `sync-centre.test.tsx`                                                              |
  | Server validation error                    | `sync-engine.test.ts` (holds back what needs it); `conflicts-and-files.test.tsx` (fix and send again)                                                             |
  | Unauthorized (another account's record)    | `offline-sync.e2e-spec.ts` (404 whatever the version; 409 for another account's id)                                                                               |
  | Conflicting edits from two devices         | `resolve-change.test.ts`, `sync-engine.test.ts` (412); browser: two devices                                                                                       |
  | A request replayed                         | `offline-sync.e2e-spec.ts` (creates, deletes, reminder done); browser: reload and closed tab                                                                      |
  | Reload or tab closed during sync           | Browser: reload and closed tab mid-send                                                                                                                           |
  | Service worker update with changes waiting | `app-worker.test.ts` (never reloads by itself); `sync-engine.test.ts` (426 pauses)                                                                                |
  | Storage full                               | `storage-limits.test.ts`                                                                                                                                          |
  | Queue upgrade                              | `outbox.test.ts` (a version 1 queue kept through the upgrade); a queue from a newer build is left as it is and saving goes online only (`storage-limits.test.ts`) |
  | Upload cut short                           | `conflicts-and-files.test.tsx` (confirm only, once the bytes are in); browser: receipt and document file                                                          |
  | Account switch with changes waiting        | `sync-engine.test.ts`, `offline-writes.test.tsx` (sign-out dialog), `sync-centre.test.tsx`; browser: switching accounts                                           |

- **Running them.** Unit: `pnpm --filter @automate/web test`. API: `pnpm --filter @automate/api test:e2e` (needs Postgres). Browser: build the web app with `VITE_OFFLINE=true`, start the API and `vite preview`, then `E2E_BASE_URL=… E2E_API_URL=… E2E_MAIL_DIR=… VITE_OFFLINE=true pnpm --filter @automate/web test:e2e`; without the flag and a base URL the offline files skip. CI's browser job does this.

## 11. Limits

- **Filters on other lists** (schedules, workshops, notifications, stations, plans and the rest) work offline only for the exact views seen online.
- **Full copies are as old as the last warm-up** (at most a day while online; one restored offline is refreshed once back online). A change made since then shows in a filtered view only after the next warm-up; the "updated" time says how old it is. Lists longer than 2,000 rows don't filter offline.
- **Sorting text** (document names) follows the database's collation on the server and code-point order on the device. They agreed in the parity test against the development database (names differing only in case included); a database with another collation could order such names differently.
- **Not kept until seen or warmed up:** every page's first view is warmed up (§5), apart from the fill-up locations map and the signed-in devices. Another page of a list, a search, another period or a record's own page needs a visit online first, unless it's answered from a full copy or opens from a list it was seen in.
- **Older copies:** a kept query that a write invalidated while it wasn't on screen keeps its older copy until it's next seen online. Its "updated" time says how old it is.
- **No badges on the list rows themselves:** a list's changes are in its "Waiting to sync" card, and every change in the Sync centre. A fix covers the fields the server names; anything else is "Try again" or discard, not the full form with both versions. A change deleted on another device can't be kept as a new record.
- **A record queued offline isn't in its list or totals** until it syncs, and can't be opened: its detail page is the server's. A vehicle added offline can't take fill-ups or other records until it syncs. An edit opened from the record's page goes back to that page, which shows the version from before the edit until it syncs.
- **Files on the device stop at 100 MB per account**, each still checked for type and the 10 MB limit. A file confirmed while its answer was lost is uploaded again, as a second copy.
- **Closing the tab or losing the connection mid-refresh signs out.** Coming back online refreshes the session first; if that answer is lost after the server rotated the refresh token, the next refresh presents the old one and reuse detection ends the session ([authentication.md](authentication.md)). Nothing queued is lost: it syncs after signing in again. A short grace period for the previous token would avoid it, at some cost to reuse detection; not done without a decision.
- **Figures for views the warm-up doesn't cover** (another period, another vehicle's document summary) say "Not available offline", or, on the documents page's four counts, stay loading until back online.
- **Last write wins, without a version,** for settings, the profile name, custom category and trip type names, a scan's notes and a station's name: a change queued offline replaces one made on another device meanwhile. "Mark all as read" replayed later also reads notices that arrived since.
- **A plan's route** is worked out by the server: a routed plan edited offline keeps its route, and a new route needs the connection.
- **Bulk changes** wait as one change ("12 expenses · Deleted"); the server skips what's gone or can't change, as it does online.
- **A reminder's done is skipped** when, before it syncs, the reminder's date was changed on another device (or done there): it's for a date the reminder has left. It shows as synced. A snooze or read state queued on the device shows on the inbox only after it syncs.
- **Another account's changes** are only counted where the browser lists its databases (not Firefox before 126). They're never shown to the account signed in, nor sent for it; they wait for their own account.
- **Without Web Locks** (Safari before 15.4) two tabs may send the same change at once; the server keeps one.
- **Deleted ids are kept 90 days.** The queue holds a create older than that until the person confirms it (§7). The clean-up runs at start-up and after uploads, not on a timer.
- **A vehicle's version moves on its own** when a fill-up, trip or service raises its odometer, so a vehicle edit queued with an older `If-Match` gets 412. The queue must re-read the vehicle after its own writes, or phase 6 shows it as a conflict.
- **Replays under another vehicle** are 409, not the existing record: the device keeps the operation as failed (phase 6).
- **Still to design in Stitch:** the header indicator, the Sync centre, the "as of" line and the install hint are interim designs, like the freshness line, the "Not available offline" state, the "Waiting to sync" card, the sign-out dialog with unsynced changes, the "Needs a connection" quick actions (now only for a session not kept on the device) and the review dialog are interim designs that follow `design-system.md`.
- **The persister is experimental** in TanStack Query 5, which is why its version is pinned. The fallback is the whole-cache persister (assessment §9.5).
- **Start-up chunk:** the offline code adds about 36 kB minified since `main` (864 → 900 kB): 15 kB for offline writes and review, 3 kB for the header indicator, the "as of" line and the install hint (the save helpers, the queue and the new components load with the pages; the engine, 6 kB, and the Sync centre, 4 kB, load apart). That chunk was already over the 700 kB warning (frontend.md §12).
- iPhone: a session survives a reload only when the API is on the same site as the app (the Pages proxy or one shared domain, `security.md` §4); otherwise Safari drops the refresh cookie and there is no "Keep me signed in" to carry on.
- The registry keeps the profile's email in plain form. Browser storage isn't encrypted; anyone with the unlocked device and its browser profile can read it, as they could open the signed-in app.

## 12. Storage on the device

Everything is in IndexedDB, through `idb`, one database per account apart from the registry. None of it holds a token, password or other secret, and none of it is encrypted by AutoMate (§11).

| Database                  | Stores                                        | Holds                                                                                                                      | Deleted when                                                                                                 |
| ------------------------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `automate-offline`        | `accounts`                                    | The account kept on this device: profile and when the server last confirmed it (§2)                                        | Signing out, a refused refresh, another account signing in; a build without `VITE_OFFLINE`                   |
| `automate-offline:<user>` | `queries`                                     | Kept query answers as JSON, keyed `query-<queryHash>`, plus `meta-warm-up` (§5)                                            | The session ends; copies older than 30 days; a build without `VITE_OFFLINE`                                  |
| `automate-outbox:<user>`  | `operations` (index `seq`), `files`, `recent` | Changes waiting (request, version seen, dependencies, status, attempts, last error); files' bytes; the last 50 synced (§7) | Only "Sign out and delete them"; never with the session, nor by a build without the flag (they wait, unsent) |

Cache Storage holds only the precached app files (§4). `localStorage` holds the theme, recent searches and the dismissed install hint.

## 13. Browser support

| Browser                                   | Works                                                                                             | Differences                                                                                                                                                            |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chrome, Edge (desktop), Chrome on Android | Everything; the browser tests run in desktop Chrome and a Pixel 7 profile                         | `persist()` is decided without asking                                                                                                                                  |
| Firefox                                   | Everything                                                                                        | Before 126, other accounts' changes aren't counted (no `indexedDB.databases()`); `persist()` may ask the person                                                        |
| Safari (macOS, iPhone, iPad)              | From 15.4 (Web Locks); 14–15.3 work, but two tabs may send the same change (the server keeps one) | May delete site data after 7 days without a visit unless added to the home screen (the install hint says so); "Keep me signed in" needs the API on the same site (§11) |
| Private windows                           | Online only where IndexedDB is refused                                                            | Nothing is kept after the window closes                                                                                                                                |

Background Sync isn't used (§8): an open window syncs on its own, so every browser behaves the same. Checked by hand so far: desktop Chrome only. Firefox, Safari on iPhone (in the browser and from the home screen) and Chrome on Android are still to check on real devices.

## 14. Troubleshooting

- **A page says "Not available offline".** It wasn't kept: open it once online. For a whole module, check the warm-up ran: the Sync centre's "Offline copies updated".
- **Changes stay "waiting" while online.** The header says why: "Can't reach AutoMate" (the API is down or waking: it retries, backing off to 5 minutes; "Sync now" tries at once), "Sign in to sync" (the session ended), "Update to sync" (the API wants a newer build: `MIN_WEB_CLIENT`).
- **A change "couldn't sync".** Its row in the Sync centre has the server's reason and **Review**. The API logs the request with its `op` id (`X-AutoMate-Op`), which is the same on every retry.
- **Looking inside (developers).** DevTools → Application → IndexedDB: `automate-outbox:<userId>` for the queue, `automate-offline:<userId>` for kept queries. Clearing site data deletes changes that haven't synced.
- **Offline doesn't start at all.** Check the build had `VITE_OFFLINE=true`, the page is on HTTPS (or localhost), `/sw.js` is served, and the session was signed in with "Keep me signed in".

## 15. Deployment

- **Build the web app with `VITE_OFFLINE=true`.** It's a build-time switch; off by default.
- **HTTPS.** Service workers need a secure context (localhost is exempt).
- **Serve `/sw.js` with `Cache-Control: no-cache`** so updates aren't held back: `deploy/Caddyfile` and `apps/web/public/_headers` already do.
- **API first, then the web app.** The API's changes are additive (client ids, `If-Match`, tombstones, the reminder's done date): older web builds keep working. Run its migrations (`prisma migrate deploy`), including `20261210120000_add_sync_tombstones`.
- **`MIN_WEB_CLIENT`** (API, optional): a web build older than this gets 426 and stops syncing until reloaded. Set it when a release changes what queued changes mean.
- **iPhone:** "Keep me signed in" survives only when the API is on the same site as the web app (the Pages proxy, or one domain); see [security.md](security.md) §4.
- **The CSP** (`vite.config.ts`) allows the API's origin and HTTPS for data, images and frames; a storage host on plain HTTP would be refused.
- **Rolling back:** build without the flag. Kept copies, the account registry and the precache are deleted at the next start; changes still waiting stay on the device, unsent, until a build with the flag returns. Let them sync first where you can.
