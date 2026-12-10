# AutoMate: offline readiness assessment (Phase 0)

|                |                                                                                                                                                                                                                               |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Date           | 10/12/2026                                                                                                                                                                                                                    |
| Code inspected | `main` at `2b9b543` (Merge pull request #55). Hosted setup read from `production` with `git show`, no checkout                                                                                                                |
| Method         | Read the code, the Prisma schema, the shared schemas and the architecture docs; listed every API route and every web query and mutation; measured the existing `apps/web/dist` build (dated 09/12/2026, not rebuilt for this) |
| Changes made   | None to code, configuration, dependencies, schemas or deployment. This file is the only output                                                                                                                                |
| Status         | Approved (D1–D10). **Phase 1 built** (10/12/2026, branch `feat/offline-foundation`): see §10.2 and [architecture/offline.md](architecture/offline.md)                                                                         |

Paths are relative to the repository root; `web/…` means `apps/web/src/…` and `api/…` means `apps/api/src/…`. "Verified" means read in code during this audit. Browser support statements are from memory and must be re-checked against current docs in Phase 1; they are marked as such.

---

## Summary

**What the audit found**

1. **The data model is already most of the way there.** Every table has a UUIDv7 `id` and an `updatedAt` (`database.md` §3), and 14 create schemas already accept a client-generated `id`. Ten create paths already treat a repeated id as "return the record I already made" (expenses, service records, maintenance schedules, components, inspections, workshops, trips, trip costs, trip plans, reminders, diagnostic scans). Because the client's id becomes the server's id, **offline-created records need no temporary-to-server id mapping**, which removes the hardest part of most sync designs.
2. **Three create paths are not safe to replay yet.** `POST /vehicles` and `POST …/fuel-entries` accept a client id but a repeat fails with 409 (registration check or primary key), and the web forms for them don't send one. `POST /documents` doesn't accept an id at all, so a retried save makes a second document.
3. **No update or delete checks what the client last saw.** Every edit is last-writer-wins. Trips compare `updatedAt` between their own read and write, but that guards a server-side race, not a stale client (production-readiness audit DATA-17 already flags this). Conflict detection has to be added.
4. **Deletes are hard deletes with no tombstones.** A replayed create can't tell "never existed" from "deleted on another device".
5. **Offline start-up signs the user out today.** The access token is memory-only and every page load calls `POST /auth/refresh` (`web/lib/api-client.ts`). `refreshSession()` treats any failure, a network error included, as signed out, so with no connection the app goes to `/login`, which itself needs the network. This is the first blocker, before any caching.
6. **There is a service worker, but it only handles push.** `apps/web/public/sw.js` caches nothing and is registered only when the user turns on push (`web/features/notifications/hooks/use-push.ts`). A browser allows one service worker per scope, so offline caching must go into this same `/sw.js`.
7. **Nearly every figure on screen is computed by the API.** Mileage, expense summaries, ownership cost, maintenance due status, document state, dashboard metrics and analytics are all server-side, and the project rule is that the UI never computes them. Offline, the app can show the last figures the server sent, clearly dated, but can't recalculate them without duplicating business logic.
8. **Query results are held only in memory.** TanStack Query is the only client store for server data (85 queries, 108 mutations across 15 feature folders), with `gcTime` 5 minutes and nothing persisted. Mutations deliberately never retry (`web/lib/query-client.ts`).
9. **Files go straight to object storage, which suits offline queuing.** Uploads take a slot, PUT to storage, then confirm. Confirm is already idempotent, and unconfirmed slots are swept after a day, so a queued upload can resume step by step without backend changes.
10. **Some features need a live outside service and stay online-only.** Reverse geocoding, place search, routing, fuel station search (Overpass), map tiles, push subscription, email and the calendar feed all fall in this group. OBD scanning is the exception: the adapter link is local and fault-code titles are bundled in the app, so scanning already works without internet, and only saving the scan needs the API.
11. **iPhone Safari is the weakest platform.** Without the API proxy or a shared custom domain, the refresh cookie is third-party and Safari drops it, so sessions don't survive a reload. Safari can also delete script-written storage after 7 days without a visit, unless the app is installed to the home screen (re-check in Phase 1).

**Recommendation.** Make the server the only source of truth. Keep TanStack Query as the client's only copy of server data and persist that cache to IndexedDB, one database per account. Add a durable **outbox** of pending changes, replayed over the **existing REST endpoints** by one sync engine. Show pending changes as their own visible layer ("Waiting to sync") instead of merging them into server figures. The backend changes are small and additive: idempotent creates for the three missing paths, an optional `If-Match` precondition on edits and deletes, and a tombstone table. There is no generic sync API and no second local entity database. Details are in §9; the decisions needing your approval are in §9.1.

---

## 1. Existing architecture

| Layer          | What is there (verified)                                                                                                                                                                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo       | pnpm + Turborepo; `apps/web`, `apps/api`, `packages/shared` (Zod schemas, types, enums, formatters, DTC titles)                                                                                                                                                                                   |
| Web            | React 19.3, Vite 8.4, TypeScript 6.0, React Router 8.5 (data router, lazy route per module from `web/app/modules.ts`), TanStack Query 5.108, Zustand 5.1, Axios 1.21, React Hook Form 7.92 + Zod 4.6, shadcn/ui on radix-ui, Recharts 3, Leaflet 1.9 (OSM tiles), onnxruntime-web (fuel scan OCR) |
| API            | NestJS, Prisma 7 with the `PrismaPg` driver adapter, PostgreSQL 17, JWT (HS256) + Passport, argon2id, pino. 35 controllers, 232 routes (147 writes), global `JwtAuthGuard`, Zod validation pipe, one exception filter, response envelope                                                          |
| Storage        | Private R2/S3 bucket (or local disk) with presigned PUT/GET; metadata in PostgreSQL; delete triggers queue keys in `storage_orphans`; sweep at start-up and after uploads                                                                                                                         |
| Background     | No queue (no Redis/BullMQ). Notification dispatch is `POST /internal/notifications/dispatch`, called from outside on a schedule; daily email digest; storage sweep in-process                                                                                                                     |
| Audit          | No audit table. Request logs (pino) with a request id; bodies never logged                                                                                                                                                                                                                        |
| Hosting (main) | Docker Compose for local and self-hosting (Caddy serves web and API from one origin)                                                                                                                                                                                                              |
| Hosting (prod) | `production` branch: Cloudflare Pages (web, `_redirects` SPA fallback, `_headers`), Render free tier (API, measured cold start 70–101 s in the production-readiness audit), Neon, R2. Optional Pages Function proxy `functions/api/[[path]].ts` serves the API at `/api/*` on the web origin      |
| PWA            | `public/manifest.webmanifest` (standalone, start `/dashboard`, one SVG icon); `public/sw.js` handles `push` and `notificationclick` only and "caches nothing"                                                                                                                                     |
| Tests          | Vitest + Testing Library (web), Jest-style unit specs and 23 e2e specs against a real Postgres (API), Playwright desktop and phone in Chromium (`apps/web/e2e`, 6 specs), all in CI                                                                                                               |

## 2. Existing data-fetching architecture

**Read path.** `component → feature hook (useQuery) → feature service → request()/requestPage()/requestAllPages() → apiClient (axios)`. Components never call the API (`frontend.md` §6).

- `apiClient`: base URL from env, 15 s timeout, `withCredentials`. The request interceptor adds `Authorization: Bearer`. The response interceptor turns every failure into `ApiError` (`status: null` when there was no response) and, on a 401 from a non-auth route, refreshes once and replays. Refreshes are shared within a tab and serialised across tabs with the Web Lock `automate:auth-refresh`.
- `QueryClient` (`web/lib/query-client.ts`): `staleTime` 60 s, `gcTime` 5 min, query retry ×2 only for network/408/429/5xx, refetch on focus and reconnect, **mutations never retry**. A failed first load renders `ErrorState`; a failed background refetch toasts.
- Lists are paginated on the server (`?page&pageSize`, `Paginated` meta); filters and search are query params and never applied on the client. `requestAllPages` is used for small sets (vehicles).
- Query keys are per feature, e.g. `["fuel", vehicleId, filters]`. After a mutation the hooks invalidate the affected keys; three hooks also update the cache directly (`use-vehicles.ts`, `use-settings.ts`, `use-dashboard-layout.ts`).

**What is kept in the browser today**

| Data                  | Where                                                                                                                                                   | Scoped to the account?          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Access token          | Zustand `session-store`, memory only                                                                                                                    | Yes; gone on reload             |
| Refresh token         | httpOnly cookie `automate_rt`, path `/api/v1/auth`, 30 days sliding (browser-session cookie without "Keep me signed in"; `rememberMe` defaults to true) | Yes (server-side)               |
| Server data           | TanStack Query cache, memory only                                                                                                                       | Cleared on sign-in and sign-out |
| Active vehicle id     | localStorage `automate.active-vehicle`                                                                                                                  | No (harmless id)                |
| Regional preferences  | localStorage via `regional-store` (persisted so the first paint formats right)                                                                          | No; survives sign-out           |
| Recent searches       | localStorage, removed by `clearSession()`                                                                                                               | Cleared on sign-out             |
| Theme, sidebar        | localStorage, cookie                                                                                                                                    | Device setting                  |
| Pending sign-up email | sessionStorage                                                                                                                                          | Tab                             |
| OBD flags             | localStorage (`parkedConfirmed`, hidden PIDs only)                                                                                                      | Device setting                  |
| OCR models            | Cache Storage `automate-ocr-ppocr-v4`, filled by the worker on the first scan                                                                           | Not personal                    |

There is no IndexedDB use, no persisted query cache and no offline queue anywhere in the repository.

**Write path.** Forms use `mutateAsync`; API field errors go onto fields through `applyServerErrors`. Twelve forms generate a client id with `crypto.randomUUID()` (expenses, service records, inspections, schedules, components, workshops, trips, trip costs, trip plans, documents' upload keys, diagnostic scans). The fuel form and the vehicle wizard don't.

## 3. Module-by-module offline readiness

Legend: **OS** offline supported · **OSL** offline supported with limitations · **ON** online only · **NA** not applicable. "Replay-safe" means a repeated create returns the existing record instead of creating another or failing.

### 3.1 Matrix

| #   | Module (prompt name)               | Read                                | Create                               | Update                        | Delete               | Files               | Needs a live outside service         |
| --- | ---------------------------------- | ----------------------------------- | ------------------------------------ | ----------------------------- | -------------------- | ------------------- | ------------------------------------ |
| 1   | Dashboard                          | OSL (last snapshot)                 | NA                                   | ON (layout, dismissals)       | NA                   | No                  | No                                   |
| 2   | Garage / Vehicles                  | OSL                                 | OSL after a fix                      | OSL                           | ON                   | Photo: ON           | No                                   |
| 3   | Fuel                               | OSL                                 | OSL after a fix                      | OSL                           | OSL                  | No                  | Address lookup, station search: ON   |
| 4   | Expenses                           | OSL                                 | OSL (manual expenses)                | OSL                           | OSL                  | Receipts: OSL       | No                                   |
| 5   | Maintenance                        | OSL                                 | OSL (records, later schedules)       | OSL                           | OSL                  | OSL                 | No                                   |
| 6   | Service History                    | OSL                                 | (part of 5)                          | (part of 5)                   | (part of 5)          | OSL                 | No                                   |
| 7   | Documents                          | OSL (metadata)                      | OSL after a fix                      | OSL                           | OSL                  | Upload OSL, view ON | Storage                              |
| 8   | Trips                              | OSL                                 | OSL (odometer/distance trips, costs) | OSL                           | OSL                  | Later               | Routing, place search: ON            |
| 9   | Analytics                          | OSL (last snapshot)                 | NA                                   | NA                            | NA                   | No                  | No                                   |
| 10  | AI Car Assistant                   | NA (M9 was dropped; no code exists) | NA                                   | NA                            | NA                   | NA                  | NA                                   |
| 11  | Notifications                      | OSL (inbox as last seen)            | Reminders: OSL                       | Read/snooze/done: OSL (later) | Dismiss: OSL (later) | No                  | Push subscribe: ON                   |
| 12  | Settings                           | OSL (cached)                        | NA                                   | ON                            | ON (account)         | Avatar: ON          | Email                                |
| 13  | Regional Preferences               | OS (already persisted locally)      | NA                                   | ON                            | NA                   | No                  | No                                   |
| 14  | Calendar Feed                      | NA (read by outside calendar apps)  | ON                                   | NA                            | ON                   | No                  | Yes                                  |
| 15  | Email Reminders                    | NA (server job)                     | NA                                   | Unsubscribe: ON               | NA                   | No                  | Yes                                  |
| 16  | Quick Actions                      | Same as the target form             | Same as the target form              | NA                            | NA                   | No                  | No                                   |
| 17  | OBD Diagnostics                    | OSL (history cached)                | Scan OS, save OSL                    | OSL (notes)                   | OSL                  | No                  | No (adapter is local; Chromium only) |
| 18  | Fuel Station Intelligence          | OSL (lists; no map tiles)           | NA                                   | Rename: ON                    | NA                   | No                  | Overpass, tiles: ON                  |
| 19  | Authentication & Account           | Session continuation: OSL (new)     | ON                                   | ON                            | ON                   | No                  | Yes                                  |
| –   | Backup & Export, transfers, import | ON                                  | ON                                   | ON                            | ON                   | ZIP                 | No                                   |
| –   | Global search                      | ON (server search)                  | NA                                   | NA                            | NA                   | No                  | No                                   |

### 3.2 Notes per module

Each note gives the endpoints, why the classification holds, and what has to change.

**1 · Dashboard** (`GET /dashboard/overview|activity|layout`, `PUT /dashboard/layout`, `POST /dashboard/dismissals`). Everything is computed server-side across fuel, expenses, maintenance, documents, trips and notifications. Offline shows the last overview with its time ("Updated 10/12/2026, 9:30 AM") and a line saying how many pending changes aren't counted yet. Layout edits and dismissals could be queued later (they are idempotent), but they aren't worth the scope in v1.

**2 · Garage** (`GET /vehicles`, `GET/PATCH/DELETE /vehicles/:id`, `POST /vehicles`, `POST /vehicles/:id/archive|restore`). Every other module depends on vehicles.

- Create isn't replay-safe: `create()` checks the registration first, so a repeat of a successful create fails with 409; with no registration it hits the primary key, also 409. The wizard sends no id.
- Registration uniqueness can only be checked online, so a queued vehicle can fail at sync and must come back to the user to fix.
- Archive is documented as idempotent.
- Delete cascades every record and asks for the plate to be typed, so it stays online-only.
- Photos are presigned links valid for an hour; offline, `VehicleImage` already falls back to the car outline.

**3 · Fuel** (`…/fuel-entries` CRUD, `fuel-summary`, station link `PUT/DELETE …/station`, `station-candidates`).

- Create is not replay-safe: the id is passed into `create`, so a repeat fails on the primary key (409). The form sends no id.
- The server re-checks the odometer order against the full history inside a per-vehicle lock (`assertOdometerInOrder`), so an offline fill-up can be rejected at sync when another device inserted readings around it. It then comes back as a field error to fix.
- Mileage is computed on read from full-tank sequences, so a queued fill-up shows "Mileage after sync" rather than a guessed figure.
- Each save writes the linked expense and raises the vehicle odometer in the same transaction. The client must never write the linked expense itself.
- Location: the GPS position is captured locally and can be queued. The address comes from server-side reverse geocoding and is skipped offline (saved without an address).
- Station linking and OSM search are online-only. The OCR scan works offline once its models are cached.

**4 · Expenses** (`/expenses` CRUD, `summary|trend|ownership|insights|report`, `import`, `bulk/*`, `:id/refunds`; `/expense-categories`, `/expense-budgets`, `/recurring-expenses` with pay/skip/postpone, `/vehicle-loans` with rate changes).

- Manual create is replay-safe already (`expenses.service.ts:280`) and the form sends a client id.
- A category must already be in the cache; creating a custom category is online-only.
- Rows linked to fuel, maintenance or trips are already read-only.
- Refunds, bulk edits, import, the printable report, budgets, recurring actions and loans are online-only in v1. They aren't keyed by a client id, so replaying them needs a proper idempotency-key store (§5.4).
- Summaries, ownership and insights are server-side figures: last snapshot only.

**5–6 · Maintenance and Service History** (schedules CRUD, pause/resume, bulk; `maintenance-overview|analytics|plan`; components CRUD with inspect/replace/remove; inspections CRUD; workshops CRUD with archive; service records CRUD and summary).

- Every create here is replay-safe already.
- Service records are the priority. Saving one updates the schedules it covers and writes a linked expense and the odometer, all server-side. Offline, due status stays at the last snapshot and is marked as such.
- Schedules and inspections can follow in a later phase.
- Component actions (replace, remove) change component history and stay online-only in v1.
- Choosing a workshop needs the cached workshop list.

**7 · Documents** (`/documents` CRUD and summary, `uploads`, `uploads/:fileId/confirm`, `:id/files/:fileId/link`).

- `createDocumentSchema` has no `id`, so a replayed create duplicates the document. Adding the optional id and the same existence check fixes it.
- Files can be queued: bytes are stored in IndexedDB, then slot, PUT and confirm resume step by step (confirm is idempotent, `attachments.service.ts:126`, and the same holds for documents).
- Viewing a file needs a 5-minute presigned link, so it is online-only; file bytes are not cached.
- Expiry state ("expiring", "expired") is computed per read; offline shows the last snapshot.

**8 · Trips** (`/trips` CRUD, `overview|analytics|summary`, `bulk`, `import`, `routes/calculate`; `/trip-categories`; `/trip-plans` with cancel/restore/complete; trip costs CRUD; fuel links; trip attachments).

- Trip and cost creates are replay-safe.
- Odometer and distance trips can be logged offline. ROUTE trips need the routing provider and stay online-only. Completing a plan also calls the router.
- The odometer is raised and corrected server-side; costs write linked expenses server-side.
- Fuel links, plans, import and categories are online-only in v1.

**9 · Analytics** (`GET /analytics/overview`). Fleet TCO is computed server-side, so offline shows the last snapshot, labelled "As of …, before N pending changes".

**10 · AI Car Assistant.** Module 9 was dropped (`CLAUDE.md`); there is no code, so nothing applies. If it is built later, it should show a plain offline message.

**11 · Notifications** (`/notifications` list, summary, refresh, read-all, `PATCH :id`, snooze, dismiss, push config and subscriptions; `/reminders` CRUD with done/reopen).

- Notifications are raised on the server from records, so nothing new appears offline, and a queued record raises its alerts only after sync.
- Reminder creates are replay-safe.
- Read, snooze, dismiss and done are naturally idempotent and can be queued in a later phase.
- Push needs the network to subscribe. Delivery is handled by the service worker whenever the device is online.

**12–13 · Settings and regional preferences** (`users/me`, email change, avatar, preferences, password, sessions, delete account). All are security-sensitive or account-wide and stay online-only. Regional preferences already persist locally, so formatting works offline. That store isn't cleared on sign-out; it isn't private, but §8 moves it under the account partition.

**14–15 · Calendar feed and email reminders.** These are server outputs read by outside apps, so they don't apply to the device being offline. Creating or rotating the feed and unsubscribing are online-only.

**16 · Quick actions** (the dashboard actions, the mobile quick-add sheet, the header "+" menu). These only navigate. Offline, each entry is enabled when its form is offline-capable, and otherwise disabled with the reason ("Needs a connection").

**17 · OBD diagnostics** (`/vehicles/:vehicleId/diagnostic-scans` CRUD, `diagnostic-codes`).

- The ELM327 session, live data and the fault-code scan run locally over Web Bluetooth or Web Serial (Chromium only), and the code titles are bundled in `packages/shared`. The `dtc-library` chunk (533 kB) must be precached for this to work offline.
- Saving a scan is already replay-safe and sends a client id.
- The VIN check compares against the cached vehicle.
- It is read-only and never clears codes, so there is no offline risk to the car.

**18 · Fuel station intelligence** (`/fuel-stations` list, summary, detail, fill-ups, rename; `/fuel-locations` map points; `station-candidates`). Station lists and details can be read from the last snapshot. The map needs tiles (OSM, no offline prefetch: tile policy and the free-services rule), so offline it shows "Map needs a connection". Fill-up coordinates are personal data, so the map endpoint is not persisted (§8). Rename and search are online-only. No station is ever guessed offline.

**19 · Authentication and account.** Login, register, verification, reset, refresh, logout and session management all need the server. The only new capability is continuing an existing session offline (§9.4). Signing out while offline can't revoke the server session; §9.4 covers what the device does instead.

**Also found:** Backup & Export (`/backup`, restore, file listing), vehicle transfers (`/vehicle-transfers`) and CSV import are bulk, cross-account or destructive, so they are online-only. Global search (`GET /search`) runs on the server, so it is online-only; searching the cached data offline is possible later, but it isn't proposed.

### 3.3 Prerequisite fixes found on the way

- **REL-5 in the production-readiness audit:** about 12 detail routes in Maintenance and Trips show "not found" for any error. Offline, that reads as "your record was deleted". They must branch on `status === 404`. Needed in Phase 2.
- **REL-9:** a failed lazy chunk after a deploy isn't recovered. The precached shell (Phase 1) fixes this for installed clients.
- **UX-11:** the manifest has only an SVG icon. iOS ignores it, and installing to the home screen is what protects Safari's storage (§7). Add PNG 192/512, maskable and `apple-touch-icon` in Phase 1.

## 4. Data dependency audit

```
User ─┬─ Vehicle ─┬─ FuelEntry ──(server writes)── Expense[source=FUEL] ── FuelStation (optional, server-managed)
      │           ├─ Expense ── ExpenseCategory (required; system or the user's own)
      │           ├─ ServiceRecord ─┬─ ServiceRecordItem ── MaintenanceSchedule
      │           │                 ├─ ServiceProvider (optional)
      │           │                 └─(server writes)── Expense[source=MAINTENANCE]
      │           ├─ MaintenanceSchedule, VehicleComponent ── ComponentEvent, Inspection ── InspectionItem
      │           ├─ Trip ─┬─ TripStop, TripCategory (optional)
      │           │        ├─ TripCost ──(server writes)── Expense[source=TRIP]
      │           │        └─ fuel links ── FuelEntry
      │           ├─ Document (vehicle optional for a licence) ── DocumentFile
      │           ├─ DiagnosticScan ── DiagnosticScanCode
      │           └─ RecurringExpense / VehicleLoan / ExpenseBudget
      ├─ Attachment (exactly one owner: expense, service record, component, inspection, vehicle photo)
      ├─ Reminder (vehicle optional), Notification (raised by the server from the records)
      └─ UserPreference, Session, PushSubscription, VehicleTransfer
Shared state: the vehicle's odometer, raised or corrected by fuel, expenses, service records and trips.
```

**Rules for offline work**

1. **No id remapping.** Every offline create carries a client UUID that becomes the server id. A record that references an offline-created parent (a fill-up on an offline-created vehicle) uses the parent's client id directly.
2. **Order and dependencies.** One account's outbox replays in the order it was recorded, one operation at a time. An operation lists the pending creates it depends on. If a dependency fails or is cancelled, its dependents are held as _blocked_ with the reason ("Waiting for Swift VXi to sync") and never sent.
3. **Server-written records are never written offline.** That covers linked expenses, the odometer, schedule due dates, notifications and mileage. After a sync the affected queries are refetched; the client doesn't patch figures itself.
4. **Server-only checks can fail at sync time:** odometer order, registration uniqueness, an archived vehicle, a deleted category or workshop. Those operations come back as _failed_ with the server's field errors, and the user fixes them in the same form.
5. **References need the referenced data cached.** A category, workshop or schedule can only be chosen offline when its list is cached; the form says so when it isn't.

## 5. Required backend changes

All are additive: an older web client keeps working unchanged.

### 5.1 Replay-safe creates for the three missing paths

Use the existing pattern ("a retried save, same client id, returns the record it already made"), inside the same transaction as the write:

| Path                                      | Change                                                                                                                                                                                                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `VehiclesService.create`                  | If `input.id` exists for this user, return it before `assertRegistrationFree`                                                                                                                                                                                |
| `FuelService.insert`                      | Same check inside the transaction, before the odometer check, scoped to `{ id, userId, vehicleId }`                                                                                                                                                          |
| `DocumentsService.create` + shared schema | Add optional `id: z.uuid()` to `createDocumentSchema`; same check                                                                                                                                                                                            |
| All replay-safe creates                   | Where the existing check uses `{ id, userId }` only, also require the same vehicle (or parent), so a replay can't return a record from another vehicle. An id that belongs to another user still ends in a 409 from the primary key, and no data is returned |

Tests: API e2e for each path, covering a create replayed after success, a replay with a different vehicle, and an id owned by another user.

### 5.2 Conflict detection on edits and deletes (optimistic concurrency)

- Add an optional `If-Match: "<updatedAt as ISO with ms>"` header to the `PATCH` and `DELETE` routes of the offline-capable entities. One helper is called inside each existing transaction after the locked read: if the header is present and differs from `row.updatedAt`, answer **412** with a new code `RECORD_CHANGED`.
- Without the header, behaviour is unchanged, so online forms keep working as they do now. They can adopt the header later for free protection against two-tab edits.
- No body is returned with the 412. The client fetches the current record with the existing `GET :id`, which already returns only what the user may see.
- `updatedAt` (`timestamptz(3)`, set by Prisma) is used instead of adding a `version` column to about 12 tables. Because the whole row's `updatedAt` also changes on server-side side effects (a fill-up raising the vehicle odometer, say), the client resolves the 412 field by field (§9.6) instead of showing a false conflict.
- Deletes: a 404 on a replayed delete means "already gone" and counts as done. A 412 means the record changed since it was viewed, and the user decides.

### 5.3 Tombstones (recommended)

- New table `sync_tombstones (user_id, entity, record_id, deleted_at)`, filled by `AFTER DELETE` row triggers on the offline-capable tables. The project already uses delete triggers for `storage_orphans`, and row triggers also fire on cascades.
- A replay-safe create whose id is in the tombstones answers **410 `RECORD_DELETED`** instead of bringing the record back. That closes the case where a create succeeded, its response was lost, and the record was deleted on another device before this one retried.
- Keep 90 days, removed by the existing in-process sweep. A device offline longer than that re-checks with the user before replaying creates older than 90 days.
- The table also gives a cheap "what was deleted since T" if incremental sync is wanted later (not proposed now).

### 5.4 What is deliberately not proposed

- **No generic `/sync` endpoint or batch API.** One user's queue is small, existing endpoints already carry every rule, and replaying them keeps a single code path for online and offline writes. Batching adds partial-failure semantics for no measured gain.
- **No `Idempotency-Key` table for v1.** Creates use the record's own id as the key, written in the same transaction as the business row, which is stronger than an interceptor-level store because they can't diverge. Updates are made replay-safe by the precondition plus the field comparison (§9.6), deletes by "404 is done", and the queued actions (archive, done, read) are idempotent by nature. A key store becomes necessary only if refunds, recurring payments, bulk edits or imports become offline-capable. That would be a later phase with its own table and retention.
- **No changes to authorization.** Every replayed request is an ordinary authenticated call through the same guards, ownership checks and Zod pipes. Client payloads never carry a `userId`.

### 5.5 Small supporting changes

- **Client version gate (optional, recommended).** The web sends `X-AutoMate-Client: <build id>`. With `MIN_WEB_CLIENT` set, the API answers **426** to older builds. The client pauses its queue and asks to update, so an old cached app never writes against a changed API.
- **Traceability.** Replayed requests send `X-AutoMate-Op: <op id>`. The request logger records it next to the request id, which makes "did this sync?" answerable from the logs without logging bodies.
- **Reachability probe.** Use the existing public `GET /api/v1/health/live` (no database). The Render cold start (70–101 s) has to be read as "API waking up", not "offline", so the probe uses its own longer timeout.
- **Rate limits.** The 120/min per route limit is enough for one-at-a-time replay. Retries honour `Retry-After` when the throttler sends it (verify in Phase 5).

## 6. Database changes

| Change                              | Needed for                            | Migration                                                                                  |
| ----------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------ |
| None to existing columns            | Client ids, `updatedAt` already there | –                                                                                          |
| `sync_tombstones` + delete triggers | §5.3                                  | One migration, hand-written trigger SQL (`--create-only`), index on `(user_id, record_id)` |
| No `version` columns                | –                                     | Using `updatedAt` instead (§5.2)                                                           |
| No idempotency table in v1          | –                                     | Only if non-idempotent actions go offline later                                            |

Rollback: the table and its triggers can be dropped without touching business data.

## 7. Browser compatibility considerations

Written from memory; checked in Phase 1 (10/12/2026) where it decides the design: Background Sync is still Chromium-only, with Mozilla and WebKit both opposed ([caniuse](https://caniuse.com/background-sync), [web features](https://web-platform-dx.github.io/web-features-explorer/features/background-sync)). Safari's 7-day limit applies in the browser only; home-screen apps count their own days of use, and WebKit grants `persist()` by heuristics such as being a home-screen app ([WebKit: Updates to Storage Policy](https://webkit.org/?p=14403)), though a 2024 report says it always returns `false` in Safari ([bug 271401](https://bugs.webkit.org/show_bug.cgi?id=271401)). The other rows are unchanged and still from memory.

| Capability                                   | Chromium (Chrome, Edge, Samsung, Android)                                | Firefox                                       | Safari / all iOS browsers                                                                                                                            |
| -------------------------------------------- | ------------------------------------------------------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| IndexedDB                                    | Yes                                                                      | Yes (private windows keep it in memory only)  | Yes (private windows: session only)                                                                                                                  |
| Service worker, Cache Storage                | Yes                                                                      | Yes; may be unavailable in private windows    | Yes, in the browser and in home-screen apps                                                                                                          |
| Background Sync                              | Yes                                                                      | No                                            | No                                                                                                                                                   |
| `navigator.storage.persist()` / `estimate()` | Yes (granted by heuristics, e.g. installed or notifications on)          | Yes (may prompt)                              | Recent versions; heuristic                                                                                                                           |
| Web Locks, `crypto.randomUUID`               | Yes (already used)                                                       | Yes                                           | Yes (already used)                                                                                                                                   |
| Storage eviction                             | Under storage pressure, unless persisted                                 | Under pressure, unless persisted              | **Script-written storage can be deleted after 7 days without a visit in Safari; home-screen apps are exempt.** Pending changes would be lost with it |
| Refresh cookie                               | Fine cross-site                                                          | Fine cross-site (stricter modes may block it) | **Dropped cross-site.** Offline start needs a session that survives reloads: needs the Pages proxy or one shared domain (`security.md` §4)           |
| Web Bluetooth / Web Serial (OBD)             | Desktop and Android                                                      | No                                            | No                                                                                                                                                   |
| `navigator.onLine`                           | `false` is reliable; `true` isn't (captive portal, LAN without internet) | Same                                          | Same                                                                                                                                                 |

Consequences for the design: foreground sync is the only path relied on; Background Sync is at most a wake-up hint (§9.7). The app prompts iPhone users to add it to the home screen before they rely on offline use, and says plainly that browser storage isn't a backup.

## 8. Security concerns

| Concern                                                                                 | Decision                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Tokens                                                                                  | Unchanged: the access token stays in memory and the refresh token in the httpOnly cookie. **Nothing secret goes into IndexedDB or Cache Storage.** The service worker never sees or stores a token                                                                                                                                                                 |
| Cache Storage                                                                           | Holds only the public app shell (hashed JS, CSS, fonts, icons, `index.html`). **The service worker never handles `/api/*` or `/storage/*`**, so no API response, signed URL or file ever lands in Cache Storage. Offline data lives in IndexedDB, read by the app                                                                                                  |
| Per-account isolation                                                                   | One IndexedDB database per account (`automate:<userId>`) holding the persisted cache, outbox and pending files. The sync engine only opens the signed-in account's database, so another account's queue can't be replayed under a different token. That client-side guard matters because the server would accept a replayed create under whichever token sends it |
| Who may use offline data                                                                | Only sessions signed in with "Keep me signed in" (already the default). That matches today's exposure: such a session already gives full access from that browser for 30 days. Without it, nothing is persisted, exactly as today                                                                                                                                  |
| Offline grace                                                                           | Offline use is allowed for at most 30 days after the last successful refresh (the cookie's own sliding lifetime). After that the app is locked until sign-in                                                                                                                                                                                                       |
| Session ended (401 on refresh: signed out elsewhere, password changed, account deleted) | Cached server data for that account is deleted at once. Unsynced changes are kept, locked and unreadable through the UI, until the same account signs in (then they sync) or the user discards them after a confirmation that says how many there are                                                                                                              |
| Sign-out                                                                                | If changes are pending: "3 changes haven't synced. Sync now / Sign out and delete them". Otherwise the account's database is deleted. Signing out offline clears the device but can't revoke the server session; the dialog says so and suggests "Sign out everywhere" once online                                                                                 |
| Account switching                                                                       | Signing in as B never shows A's data. If A has pending changes, B sees only "Another account has unsynced changes on this device" (masked email), with no option to send them                                                                                                                                                                                      |
| Location data                                                                           | Fill-up coordinates are personal data (`security.md` §2). The map endpoint (`/fuel-locations`) is not persisted, and queued fill-ups keep coordinates only until they sync                                                                                                                                                                                         |
| Signed URLs in cached responses                                                         | Vehicle photo links (1 h) are stripped before persisting. Document and attachment links are never persisted                                                                                                                                                                                                                                                        |
| XSS                                                                                     | A persisted cache can be read without a token, so an XSS bug exposes a little more than before. The web app has no CSP (audit SEC-11); add one in Phase 8                                                                                                                                                                                                          |
| Encryption claims                                                                       | None. IndexedDB is not encrypted by the app; the docs and UI must not say otherwise. The device's own disk encryption and lock screen are the protection                                                                                                                                                                                                           |
| Replayed operations                                                                     | Always sent with the current account's token, and re-validated and re-authorized by the server like any request. Nothing about ownership is trusted from the queued payload                                                                                                                                                                                        |

## 9. Recommended architecture

### 9.1 Decisions to approve

| #   | Decision                      | Recommendation                                                                                                                                                                                                                                | Main alternative and why not                                                                                                                                                                                  |
| --- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Where offline reads come from | **Persist the TanStack Query cache** to IndexedDB, per account                                                                                                                                                                                | A local entity database (Dexie stores per entity) with delta sync. It would need client copies of mileage, cost, due-date and summary logic: a second source of truth, which the brief and `CLAUDE.md` forbid |
| D2  | How writes work               | **Online first, queue on failure.** Try the request; on no response, timeout, 502–504 or a known-offline state, put it in the outbox                                                                                                          | Always queue. Online users would lose instant field errors (odometer order, duplicate plate) that the server alone can check                                                                                  |
| D3  | v1 offline write scope        | Fuel fill-ups, manual expenses, service records, odometer/distance trips and trip costs, vehicle create/edit/archive, document metadata, diagnostic scan saves. Then reminders, schedules, inspections, notification actions, and files (§10) | Everything at once                                                                                                                                                                                            |
| D4  | Conflict detection            | `If-Match` on `updatedAt` (§5.2), field-level resolution on the client (§9.6)                                                                                                                                                                 | A `version` column on about 12 tables: migrations plus increments in every write path, for the same result                                                                                                    |
| D5  | Tombstones                    | Adopt (§5.3)                                                                                                                                                                                                                                  | Defer, and accept that a deleted record can rarely come back                                                                                                                                                  |
| D6  | IndexedDB library             | **`idb`** (small promise wrapper, native versioned upgrades)                                                                                                                                                                                  | Dexie: richer queries we don't need because entity tables aren't stored                                                                                                                                       |
| D7  | Service worker tooling        | **Workbox** precaching in the existing `/sw.js`, through `vite-plugin-pwa` in `injectManifest` mode if it supports Vite 8 at that time, otherwise `workbox-build` run after `vite build`                                                      | A hand-written precache: easy to get wrong on install atomicity and old-cache cleanup                                                                                                                         |
| D8  | Offline filters and paging    | Phase 2 shows cached views. Phase 2b adds local filtering for Fuel, Expenses, Service records, Trips and Documents from a full per-vehicle copy of each list, with the filter rules in `packages/shared` and parity tests against the API     | Accept "filters need a connection" offline                                                                                                                                                                    |
| D9  | Background Sync               | Not in v1; later at most a wake-up hint (§9.7)                                                                                                                                                                                                | Full sync in the service worker, which would need tokens there                                                                                                                                                |
| D10 | Deployment prerequisite       | Production uses the Pages API proxy or one shared domain before offline is announced                                                                                                                                                          | Offline start would not work on iPhone                                                                                                                                                                        |

New dependencies, if approved: `idb`, `@tanstack/react-query-persist-client` (and its core), Workbox (`workbox-precaching`, `workbox-routing`, via `vite-plugin-pwa` or `workbox-build`), and `fake-indexeddb` for tests only. Nothing else.

### 9.2 Shape

```
            ┌──────────── web (one tab holds the sync lock) ────────────┐
 forms ──▶ feature hooks ──▶ requestOrQueue() ──online──▶ apiClient ──▶ API (unchanged rules)
                │                  │ offline / no response                ▲
                │                  ▼                                      │ replay, one at a time,
                │            outbox (IndexedDB) ──▶ sync engine ──────────┘ in order, If-Match
                │                  ▲ status                    │ success → invalidate queries
                ▼                  │                           ▼
          TanStack Query ◀── persisted per account in IndexedDB (read cache, dated)
                ▲
 pages ─────────┘   + "Waiting to sync" layer from the outbox   + connectivity store (probe-based)

 service worker (/sw.js): push (as today) + precached app shell + navigation fallback; never /api
```

### 9.3 Connectivity

One small Zustand store with the states `online`, `offline`, `reconnecting`, `api-unreachable` (the API is waking up or down) and `syncing`. Inputs:

- `online`/`offline` events (`offline` is trusted, `online` only triggers a probe);
- the outcome of every API call (no response or a 502–504 counts as a failure; any response counts as proof of reach);
- the `/health/live` probe with backoff;
- page visibility.

TanStack Query's `onlineManager` is wired to this store, so queries pause instead of erroring while offline and resume on reconnect. `navigator.onLine` is never the only signal.

### 9.4 Session continuation offline

- `refreshSession()` separates "the server said no" (401: signed out, as today) from "no answer" (no response, timeout, 502–504). On no answer, when this device has an offline record for the last account (non-secret: user id, name, masked email, `rememberMe`, last successful refresh), the status becomes a new **`offline`** state instead of `anonymous`.
- `RequireAuth` admits `offline`. The UI shows cached data and queues writes; no API call is attempted until the connection is back, and then the refresh runs first.
- When the refresh succeeds for the same user id, the queue syncs. When it returns 401, the rules in §8 apply. When it returns a different user (impossible with one cookie, but checked anyway), nothing is sent.
- Pages that need the server (settings, backup, search) show "Needs a connection" in the shell instead of failing.

### 9.5 Reads

- **Persistence.** The cache is persisted per account. Prefer TanStack Query's per-query persister, which restores each query from storage only when it's used, so memory and `gcTime` stay as they are; it was marked experimental at last check, so confirm its status for 5.108 in Phase 1. The fallback is the whole-cache persister with a filter and `gcTime` raised to match `maxAge`. Defaults: `maxAge` 30 days, and a manual cache-format version, not the build id, so a deploy doesn't wipe offline data.
- **Not persisted:** auth and session lists, search, geocoding and station search results, signed links, `/fuel-locations`, backup and transfer data.
- **Prepare for offline.** After sign-in, and again daily when online, a bounded warm-up fetches vehicles, the dashboard overview and, for each active vehicle, the first page of fuel, expenses, service records, trips and documents, their summaries, the maintenance overview, categories, workshops and trip categories. The sync centre shows when that last finished.
- **Freshness.** Every screen showing cached data offline gets one line: "Offline · updated 10/12/2026, 9:30 AM". Server aggregates add "N pending changes not counted yet". A query never fetched shows a "Not available offline" empty state.
- **Detail pages** are seeded from the cached list row (`initialData`) so a record seen in a list can be opened offline. Needs the REL-5 fix.

### 9.6 Writes, outbox and sync engine

**Operation record** (one IndexedDB store, `outbox`):

```
opId (uuid) · seq (order) · userId · entity · entityId · kind (create | update | delete | action)
method · url · body · base { updatedAt, fields } · dependsOn [opId] · files [blob ids]
status (pending | syncing | retry-wait | blocked | failed | conflict) · attempts · nextAttemptAt
lastError { status, code, message, fieldErrors } · createdAt · updatedAt · schemaVersion · clientBuild
```

**Saving.**

1. Validate with the same shared Zod schema the form already uses.
2. Write the operation, and any file blobs, in one IndexedDB transaction.
3. Only then tell the user "Saved on this device. It will sync when you're back online." If the write fails (quota, blocked storage), the form stays open with its values and an error. Nothing is ever reported as saved when it wasn't.

**Coalescing**, so the queue stays small and conflicts stay rare:

- an edit to a pending create is merged into the create;
- a delete of a pending create removes both, so nothing is sent;
- an edit after an edit merges, keeping the first base;
- a delete after an edit becomes a delete, keeping that base.

**Replay.**

- One tab at a time, with the Web Lock `automate:sync:<userId>`. A `BroadcastChannel` tells other tabs to refresh their view of the outbox.
- Operations run strictly in `seq` order, but a failed or conflicted one blocks only its dependents and later operations on the same record; independent operations continue.
- Each request goes through `apiClient`, so token refresh and error normalisation are reused, with `If-Match` for updates and deletes and `X-AutoMate-Op`.
- Success removes the operation, records it in a "recently synced" list (the last 50) and, at the end of the run, invalidates the queries so the server's figures replace the pending layer.

**Results**

| Answer                                                                   | Outcome                                                                                                                                                            |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2xx; create answered with the existing record                            | Synced                                                                                                                                                             |
| No response, timeout, 502–504                                            | `retry-wait`. Backoff 2 s × 2ⁿ, capped at 5 min, full jitter; reset (staggered) when connectivity returns. No attempt limit, because being offline isn't a failure |
| 429                                                                      | `retry-wait` after `Retry-After`, or backoff                                                                                                                       |
| Other 5xx                                                                | `retry-wait`, at most 8 attempts, then `failed` (data kept; "Try again")                                                                                           |
| 401 after the interceptor's refresh                                      | Queue paused: "Sign in to sync". Operations untouched                                                                                                              |
| 400 / `VALIDATION_ERROR`, 409 (`CONFLICT`: duplicate plate, budget), 413 | `failed`, with field errors; "Fix" opens the form pre-filled from the operation                                                                                    |
| 403, or 404 on a create                                                  | `failed`: "This vehicle is no longer in your account"                                                                                                              |
| 404 on update                                                            | `conflict` of kind "deleted elsewhere": keep as a new record, or discard                                                                                           |
| 404 on delete                                                            | Synced (already gone)                                                                                                                                              |
| 410 `RECORD_DELETED` (tombstone)                                         | `conflict`: "Deleted on another device"                                                                                                                            |
| 412 `RECORD_CHANGED`                                                     | Fetch the current record, then compare field by field (below)                                                                                                      |
| 426                                                                      | Queue paused: "Update AutoMate to keep syncing"                                                                                                                    |

**Field-level resolution on 412**, as a pure function in `packages/shared` with unit tests. Values are compared after normalising through the shared schemas (decimals with `decimal.js`, dates as ISO):

- Every changed field already equals the server's value: this edit was already applied (its response was lost), so it counts as synced.
- No changed field differs between the base and the server: retry once with the new `updatedAt`. This covers server-side side effects such as the odometer.
- Otherwise it is a real conflict. The user sees the conflict screen showing, per field, "On this device" and "On the server", with **Keep mine** (re-send with the new `updatedAt`), **Keep the server's** (drop the operation) or **Edit** (open the form with both values). The local data is kept until they choose.

**Per entity:** new fuel entries, expenses, trips and records are append-only and protected from duplicates by their id. Edits and deletes use the precondition. Vehicle edits always go through field-level resolution. Document file sets (`fileIds` replace the set) are treated as one field.

**Scheduling.** Sync runs:

- at start;
- after the session is restored;
- on the `online` event, once the probe confirms the API answers;
- when the page becomes visible;
- after any successful API response while operations are waiting;
- every 60 s while operations are waiting (with backoff);
- on "Sync now".

### 9.7 Attachments

Pending files are stored as `Blob`s in an IndexedDB store `files`, with name, type, size and the owning operation. Rules:

- the same types and 10 MB limit as the server, checked before saving;
- the image downscale already used (`utils/image.ts`) runs first;
- a total cap per account (proposed 100 MB) and a warning from `navigator.storage.estimate()` when the origin is above 80 % of its quota.

The upload is a step operation that depends on its record's create:

1. take a slot and store the returned `fileId`;
2. PUT the file; if the slot has expired, take a new one and leave the old row for the existing sweep;
3. confirm, which is idempotent.

Large files never go into Cache Storage. A missing blob (evicted) turns the operation `failed` with "The file is no longer on this device; add it again". A file is called uploaded only after confirm succeeds.

**Background Sync (later, optional):** on Chromium, register a `sync` tag when operations are waiting. The service worker's handler only messages an open AutoMate window to run its foreground sync. With no window open it does nothing, because the worker holds no token.

### 9.8 Service worker and app shell

- **Same `/sw.js`.** The push handlers stay unchanged, and precaching and routing are added (Workbox).
- **Registration** moves from "when push is turned on" to app start, only for signed-in sessions with offline enabled.
- **Precached:** `index.html`, all hashed JS and CSS (route chunks included, so every page opens offline; that includes `dtc-library` and the charts), fonts, icons and the manifest. Measured on the existing build: about **3.8 MB raw, about 1.15 MB gzipped** (JS 967 kB, CSS 32 kB, fonts 147 kB gzipped).
- **Excluded from precache:** the ONNX Runtime wasm (14.8 MB) and the OCR models (15 MB), which the OCR worker already caches on first use in its own cache. Old-cache cleanup must leave `automate-ocr-*` alone.
- **Navigation:** SPA routes are served from the cached `index.html`, except `/api/*` and `/storage/*`, which the worker never touches. Hashed assets are cache-first; nothing user-specific is cached at runtime.
- **Updates:** no `skipWaiting` on install. A waiting worker shows "A new version is ready" with **Reload**, offered only when no sync is running. It never reloads by itself, because forms with unsaved input can't be detected reliably. The queued data survives the reload anyway, since it's already in IndexedDB.
- **Compatibility:** the outbox's `schemaVersion` is migrated in IndexedDB upgrades; operations recorded by an older build are re-validated by the server like any request, and land in `failed` (data kept) if the contract changed. Optionally, the version gate (§5.5) stops old builds from writing at all.
- **Headers:** `sw.js` and `index.html` must not be cached long. Pages' defaults already revalidate HTML; add an explicit `Cache-Control: no-cache` for `/sw.js` in `_headers`.

### 9.9 UI (needs Stitch designs first)

New or changed surfaces:

- the connectivity indicator in `AppHeader` (offline, reconnecting, syncing N, sync failed);
- the **Sync centre** (pending, failed, conflicts, recently synced, last successful sync, last warm-up, storage use, "Sync now", per-item details, fix, retry and discard);
- the conflict review sheet;
- the "Waiting to sync" section and row badges on the five core lists;
- the "Not available offline" and "Needs a connection" states;
- the sign-out dialog with pending changes;
- the "other account has unsynced changes" notice;
- the "Add to home screen for offline use" hint on iOS.

These screens don't exist in Stitch. Per the `automate-design` skill they must be generated in the Stitch project first ("Sync Centre — Desktop/Mobile", "Resolve Conflict — …", and so on), or marked "to design" in the pull request. Copy follows the skill: sentence case, no technical errors shown, "saved on this device" kept distinct from "saved".

## 10. Implementation phases

Each phase ships behind a build flag (`VITE_OFFLINE`, off by default), then a per-device setting "Use AutoMate offline on this device". It ends with tests, docs and a stop for your approval. Sizes are rough: S is days, M about a week, L more.

| Phase | Scope                                                                                                                                                                                                                                                                                                                                                            | Size   |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| 1     | **Foundation.** Per-account IndexedDB (`idb`) with versioned upgrades and failure handling; account registry; connectivity store + `onlineManager` + probe; Workbox precache in `/sw.js` with the update prompt; PNG icons; `refreshSession` network-vs-401 split and the `offline` session state; sign-out and account-switch rules; persistent storage request | M      |
| 2     | **Offline reads.** Persisted query cache with filter, `maxAge`, cache version; warm-up; freshness lines; "Not available offline"; detail pages seeded from lists; REL-5 fix. **2b:** local filtering for the five core lists (D8)                                                                                                                                | M (+M) |
| 3     | **Backend support** (moved before the outbox because the outbox relies on it). Replay-safe creates for vehicles, fuel and documents; `If-Match` / 412 on offline-capable PATCH and DELETE; tombstones + 410; client version header; op id logging. API e2e tests                                                                                                 | M      |
| 4     | **Outbox and sync engine.** Operation store, coalescing, `requestOrQueue`, ordering and dependencies, error classes, backoff, lock + BroadcastChannel, scheduling, field-level resolution (pure, tested)                                                                                                                                                         | L      |
| 5     | **Offline writes, v1 scope (D3).** Client ids in the fuel form and vehicle wizard; the in-scope forms route through `requestOrQueue`; "Saved on this device"; pending layer on lists; quick actions enabled or disabled per form                                                                                                                                 | M      |
| 6     | **Conflicts and files.** Conflict screen; fix-and-retry from failed operations; queued uploads for expense receipts, service record attachments and document files                                                                                                                                                                                               | M      |
| 7     | **UX.** Header indicator, Sync centre, dashboard and analytics "as of" lines, iOS install hint (after the Stitch screens)                                                                                                                                                                                                                                        | M      |
| 8     | **Hardening.** Second write wave (reminders, schedules, inspections, notification actions); CSP; storage caps and quota handling; performance checks (start-up chunk budget, persister write cost); optional Background Sync hint                                                                                                                                | M      |
| 9     | **Testing and docs.** Full offline regression (§10.1), two-device tests, `docs/architecture/offline.md`, user guide, deployment notes                                                                                                                                                                                                                            | M      |

The order differs from the brief in one place: backend support (brief phase 5) comes before the outbox, because replaying writes against non-idempotent endpoints would be unsafe even in testing.

### 10.1 Test plan outline

- **Unit (Vitest, `fake-indexeddb`):** coalescing, ordering and dependencies, error classification, backoff with jitter, field-level resolution, cache filter, session state transitions, quota handling.
- **API e2e:** replay after success for every offline-capable create; replay with a foreign or other-vehicle id; `If-Match` match, mismatch and missing; delete replay; tombstone 410; 426 gate.
- **Playwright (Chromium, desktop and phone):** the brief's 17-step core scenario. Plus failure injection with `route()`:
  - 500, 429 with `Retry-After`, slow responses, the API dropping mid-sync;
  - reload and tab close during sync;
  - service worker update while operations are pending;
  - quota exceeded (stubbed);
  - account switch with pending operations.
    Two browser contexts act as two devices for conflict tests. Phase 1 found that `context.setOffline()` cuts the page's requests and the reload is answered from the precache; the worker's own requests weren't exercised (it makes none yet), so phase 4 re-checks before relying on it.
- **Manual:** iPhone Safari in the browser and from the home screen (needs the proxy deployment), Firefox, Android Chrome.

### 10.2 Phase 1 status

Built as planned, behind `VITE_OFFLINE`; [architecture/offline.md](architecture/offline.md) describes it. Departures from the plan above:

- **`onlineManager` moves to phase 2.** Pausing queries that have nothing cached would show endless skeletons; it's wired with the persisted cache.
- **Per-account databases start in phase 2**, with their first store. Phase 1 has only the account registry (`automate-offline`).
- **Who may open offline** comes from the server: `AuthSession` now carries `persistent` ("Keep me signed in"), an additive API change. The registry keeps the profile (id, name, email, created), not a masked email, because the shell shows it.
- **Sign-out still needs the network**, as before: only the server clears the httpOnly cookie.
- **Rollback:** a build without the flag deletes the registry at start and the precache on activate.
- `vite-plugin-pwa` 2.0 supports Vite 8, so D7 uses it (`injectManifest`). The worker moved from `public/sw.js` to `src/sw.ts`.

### 10.3 Phase 2 status

Offline reads are built behind `VITE_OFFLINE` ([architecture/offline.md](architecture/offline.md) §5), with the per-query persister (D1) pinned to the query core's exact version. There are no API or database changes. Departures from the plan above:

- **Restoring a kept copy asks the server too**, however fresh the copy looks, as a reload did. Without that, a record deleted or transferred elsewhere stayed on screen until it went stale; the browser test for vehicle transfers caught it. A 404 drops the copy from the screen and the device.
- **Offline, a refresh of data on screen waits for the connection** instead of failing, so pages built on `isError && !data` keep their data. Queries with nothing kept fail at once into the shared `ErrorState`, which now says "Not available offline".
- **Expense details aren't seeded from lists:** their shape differs from the list rows. Seeded: vehicles, fill-ups, maintenance schedules, service records, workshops, trips, trip plans and documents.
- **Fuel station history is kept** (`fuel-stations`): it's the user's own data. Station candidates and fuel locations are not.
- **Invalidating doesn't delete stored copies:** a query invalidated while off screen keeps its older copy, dated, until it's next seen online.
- **The warm-up covers queries with fixed keys only**, through the hooks' shared `queryOptions`. Filtered and later pages come with local filtering (2b, not built).
- **The REL-5 fix** (detail pages that read any failure as "not found") covers the 15 Trips and Maintenance detail and edit pages.

### 10.4 Phase 2b status

Offline filters are built for the five lists of D8 ([architecture/offline.md](architecture/offline.md) §5). Departures from the plan:

- **Full copies per account, not per vehicle, for expenses, trips and documents**: their pages list every vehicle's at once. Fill-ups and service records are copied per vehicle, as their endpoints are.
- **The trip and service record summaries** also work offline from the copies, so a filtered history shows its count and totals.
- **A view kept exactly as seen wins** over one worked out from the copy; answers from the copy are dated like it and never stored.
- **Copies are capped at 2,000 rows**; a longer list isn't filtered offline rather than filtered from part of it.
- **API fix found by the parity test:** service record, trip and document searches treated `%` and `_` as wildcards (Prisma's `contains` doesn't escape them), unlike expenses. All four now search literally through `literal()` (`apps/api/src/common/search.ts`). Global search and the workshop list have the same issue and are left as they are.
- **Fuel's API now filters with the shared function**, and the document state rule (`documentState`) moved to `@automate/shared`; the API re-exports it.

### 10.5 Phase 3 status

The API side of offline writes is built ([architecture/api-conventions.md](architecture/api-conventions.md) §8, [architecture/offline.md](architecture/offline.md) §6). Departures from the plan:

- **Replayed creates must match the parent too.** The eleven existing checks only matched the id and account; they now also match the vehicle (or trip) the create was sent under, where the record has one. The same id under another vehicle is 409, never the other record.
- **Tombstones on 13 tables**, not just the D3 seven: every table with a client-id create, so a replayed create of a schedule, part or reminder can't bring one back either. Records removed with their account leave nothing (the trigger skips them, and a trigger on `users` clears the account's earlier ones).
- **The version gate is a guard, not middleware**, so the 426 goes through the error filter like any other error. It runs before the rate limit and the sign-in check. The build id is the web's build time, so `MIN_WEB_CLIENT` is a time.
- **`If-Match` covers the seven D3 entities.** Other offline-capable records (schedules, parts, inspections, workshops, plans, reminders, scans) keep last-write-wins on edits until they're queued offline.

### 10.6 Phase 4 status

The queue and the sync engine are built, with no form using them yet and no screens ([architecture/offline.md](architecture/offline.md) §7). Departures from the plan:

- **The queue has its own database per account** (`automate-outbox:<userId>`), not a store in the kept-queries database. Ending a session deletes that one; queued changes must survive it (§8).
- **Merging happens only with changes never sent.** A create or edit sent without an answer may already be on the server, where a merged edit would be lost when the replay returns the existing record.
- **Deleting a create never sent drops what's queued on it** (its fill-ups, say) rather than holding them as blocked, as the server's own delete would remove them with it. A create that fails or is discarded still blocks what depends on it.
- **The field comparison is in `apps/web/src/lib/offline/resolve-change.ts`**, not `packages/shared`: only the web uses it, and the shared package has no test runner.
- **When it runs:** queueing a change doesn't start a sync (it was queued because nothing answers); the connection coming back does. That trigger stands in for "after any successful API response". It skips the backoff at most every 30 seconds, because a connection that answers the health check while dropping every request made the engine loop in testing.
- **Creates older than 90 days are held** until the person confirms them, in the engine rather than in a later screen, so phase 5 can't send one by accident.
- **Files** (pending uploads) are phase 6, with the store they need.

### 10.7 Phase 5 status

The D3 forms save on the device when the API doesn't answer ([architecture/offline.md](architecture/offline.md) §8). Departures from the plan:

- **The services route through the queue, not the forms.** `fuelService.create` and the rest build the change (`lib/offline/save.ts`), so every caller of an in-scope call gets the same behaviour; the hooks only tell "saved" from "saved on this device".
- **The document form makes its id too** (documents took an id in phase 3), besides the fill-up form and the vehicle wizard.
- **Out of D3, kept online:** restoring and deleting a vehicle, a scan's notes (no `If-Match` on the API), and backup restore.
- **The sign-out dialog is built here**, not in phase 7, as phase 4's limits asked. The notice another account sees stays in phase 7.
- **No row badges:** the "Waiting to sync" card lists edits and deletes as well as creates; badges on the rows themselves wait for the Stitch designs (phase 7).
- **To design in Stitch:** "Waiting to Sync — Desktop/Mobile", "Sign Out With Unsynced Changes — Desktop/Mobile" and the quick-add "Needs a connection" state are interim designs from `design-system.md`.

### 10.8 Phase 6 status

Changes that need the person can be reviewed and settled, and files wait on the device ([architecture/offline.md](architecture/offline.md) §8). Departures from the plan:

- **Fix means the fields the server named**, corrected in the review dialog, rather than the full form pre-filled from the change: every refusal seen in practice (odometer order, a plate already in the garage) names its field, and it works the same for all seven records.
- **No "Edit" with both versions, and no "keep as new"** for a change deleted on another device: "Keep mine" already sends only this device's fields, and a deleted record's change can be discarded.
- **Files are kept as `ArrayBuffer`s** in the queue's own database (version 2, store `files`), not `Blob`s: every browser stores those, and test IndexedDB doesn't clone `Blob`s.
- **A document's files are queued when the document is saved**, not when picked, so they follow its create; a file picked while the API answers uploads at once as before.
- **The 100 MB cap and the storage warning** move to phase 8 with the rest of the quota work.
- **To design in Stitch:** "Resolve Change — Desktop/Mobile" (the review dialog), interim from `design-system.md`.

### 10.9 Phase 7 status

The header indicator, the Sync centre, the "as of" line on the dashboard and analytics, the iPhone install hint and the notice about another account's changes are built ([architecture/offline.md](architecture/offline.md) §8). Departures from the plan:

- **Built before the Stitch screens:** "Sync Centre — Desktop/Mobile", the header indicator, the "as of" line and the install hint are interim designs from `design-system.md`, to design in Stitch and compare.
- **The Sync centre lives under Settings** (`/settings/sync`, also in the account menu and behind the header indicator), not in the sidebar: it's needed rarely, and the header points to it whenever something's waiting.
- **No row badges** on the lists: each list's "Waiting to sync" card already names its changes, edits and deletes included.
- **Another account's changes are counted, not named:** saying whose they are would show one account's details to another.
- **The install hint shows on iPhone and iPad only**, until dismissed; other browsers don't clear storage after a week.

### 10.10 Phase 8 status

Storage limits, the CSP and the performance checks are done ([architecture/offline.md](architecture/offline.md) §8). Departures from the plan:

- **Split in two:** the second write wave (reminders, schedules, inspections, notification actions) is phase 8b. It needs `If-Match` on those records in the API first (§10.6), so it's a change of its own.
- **The CSP is a meta tag** in the built `index.html`, not a header per host: Caddy, Pages and the test preview all serve it, and the inline theme script's hash is worked out at build time. It applies to every build, not only with `VITE_OFFLINE`. `connect-src`, `img-src` and `frame-src` allow HTTPS, because the storage host is a deployment setting; scripts are limited to the site.
- **No Background Sync hint** (D9): an open window already syncs when the connection comes back, and with none open the worker can't sync without a token.
- **No new chunk budget check:** the start-up chunk was over Vite's 700 kB warning before offline support; the offline share (35 kB) is recorded in offline.md §11.

### 10.11 Phase 8b status

Reminders, schedules, inspections and the inbox's read, snooze and dismiss save on the device ([architecture/offline.md](architecture/offline.md) §8). Departures from the plan:

- **A reminder's done carries its date, not a version.** The API takes `{ dueDate }` on `POST /reminders/:id/done` and leaves a repeating reminder that has moved past it as it is. A version would have let a done be dropped silently after a 412 (the engine counts a refused action as applied).
- **`If-Match` added** to schedule, inspection and reminder edits and deletes; reminders' writes now lock their row in a transaction, like the others.
- **Notification actions carry no version:** they're the person's own view of an alert, so the latest wins, and one already gone from the server counts as done.
- **Left online only:** "Mark all as read" (it reads the server's list), a template's schedules added together, and workshops, parts, plans, budgets and recurring payments.

### 10.12 Phase 9 status

The regression, the documentation and the deployment notes are done ([architecture/offline.md](architecture/offline.md) §10, §12–§15; [guides/offline.md](guides/offline.md); [deployment/self-hosting.md](deployment/self-hosting.md)). The regression found five problems, fixed here:

- **An edit sent again after a 412 put back fields it never changed.** Forms send every field; after a change elsewhere to other fields, the engine resent the whole form on the new version, so another device's change to those fields was overwritten without asking. Now only the fields this device changed count, for the comparison and for what's sent ("Keep mine" already did this). The same fault made such fields show as conflicts.
- **Four first views weren't warmed up:** the maintenance overview (fetched without the page's period), the trips overview, the expenses monthly chart and the documents counts. Each now has its page's own query options and default, shared with the warm-up. The documents counts had stayed loading for good offline.
- **The self-hosted web image couldn't turn offline support on:** `VITE_OFFLINE` now goes through its build, and a blank value reads as off.
- **No test for a queue a newer build had upgraded** (after a rollback): it's left as it is, and saving goes online only.
- **Signing back in waited out the backoff.** Changes that had failed while the account was signed out sent only when their backoff ran out (up to 5 minutes). Signing in now sends them at once, and a forced sync asked for while another is waiting or running is no longer dropped.

Found and not changed, for a decision: **a session refresh cut short signs out.** Coming back online refreshes the session; if the tab closes or the connection drops after the server rotated the refresh token but before the answer arrives, the next refresh presents the old token and reuse detection ends the session. Nothing waiting is lost. A grace period of a few seconds for the previous token would avoid it, but it relaxes a security check, so it's left to you.

Departures from the plan:

- **Browsers:** desktop Chrome and a Pixel 7 profile (Chromium) in Playwright. Firefox, Safari on iPhone (browser and home screen) and Chrome on a real Android phone still need checking by hand; Playwright's WebKit isn't Safari's storage or service worker behaviour.
- **Desktop only** for the failure, two-device and account tests: they exercise the same engine on any screen. The core scenario runs on both.

## 11. Risks and rollback

| Risk                                                                             | Likelihood       | Mitigation                                                                                                                                                  |
| -------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pending changes lost to browser eviction (Safari 7-day rule, clearing site data) | Medium (iOS)     | Persistent storage request; home-screen install hint; the Sync centre shows pending counts prominently; the docs say storage isn't a backup                 |
| Users trust offline figures as current                                           | Medium           | Every cached view is dated; aggregates say what they exclude; pending items are visibly separate                                                            |
| Sync fails on server-only rules (odometer order, duplicate plate)                | Medium           | Fix-and-retry from the operation with the server's field errors; data never dropped                                                                         |
| Cross-account replay                                                             | Low              | Per-account databases; the engine opens only the signed-in account's; tests for switching                                                                   |
| Stale app code after deploys                                                     | Medium           | Prompted updates; outbox schema versioning; optional 426 gate; additive API changes only                                                                    |
| The per-query persister API changes (experimental)                               | Medium           | Pin the version; fallback to the whole-cache persister (§9.5)                                                                                               |
| `vite-plugin-pwa` lags Vite 8                                                    | Medium           | `workbox-build` after `vite build` (D7)                                                                                                                     |
| Start-up gets slower                                                             | Low              | Restore queries lazily; open IndexedDB after the first paint; check against the bundle budget (the startup chunk is already over it per the SSR assessment) |
| Filter rules drift between API and the offline copy (2b)                         | Medium           | Predicates in `packages/shared`, parity tests on the same fixtures                                                                                          |
| Render cold start mistaken for offline                                           | High (free tier) | Distinct "API waking up" state with a longer probe timeout                                                                                                  |

**Rollback**

- **Web:** turn the flag off. The build then registers a `/sw.js` that keeps push, removes the `automate-shell-*` caches and stops precaching. Push and the OCR cache are untouched. Because pending changes may exist, a rollback build keeps a **drain-only** mode: the sync engine and the Sync centre stay until every queue is empty, and new writes go online only. Deleting the IndexedDB databases happens only after they are drained, or after the user confirms.
- **API:** every change is additive and optional (headers, optional ids, new codes), so older clients are unaffected. To roll back, ignore `If-Match`, then drop the tombstone triggers and table in a later migration.
- **Database:** one new table plus triggers; dropping them touches no business data.

---

### Appendix: evidence

- Client-id fields: `packages/shared/src/{vehicles,fuel,expenses,maintenance/*,trips,notifications,diagnostics}/*.schema.ts` (`id: z.uuid().optional()`); none in `documents/document.schema.ts`.
- Replay handling: `expenses.service.ts:280`, `maintenance.service.ts:206`, `service-records.service.ts:211`, `inspections.service.ts:114`, `providers.service.ts:69`, `components.service.ts:249`, `trips.service.ts:185`, `trip-costs.service.ts:111`, `trip-plans.service.ts:107`, `reminders.service.ts:92`, `diagnostic-scans.service.ts:155`. Not handled: `vehicles.service.ts:56`, `fuel.service.ts:151`, `documents.service.ts:183`.
- Last-writer-wins edits: no client precondition in any service; trips' internal check at `trips.service.ts:225`.
- Session start: `web/app/router/guards.tsx` (`SessionGate`), `web/lib/api-client.ts` (`refreshSession` clears the session on any failure).
- Service worker: `apps/web/public/sw.js`, registered only in `web/features/notifications/hooks/use-push.ts:71`.
- Upload confirm idempotency: `attachments.service.ts:126`.
- Build sizes: `apps/web/dist/assets`, 286 files; largest are the ONNX wasm (14.8 MB), `index` (864 kB), `dtc-library` (533 kB), `chart` (391 kB), `map-tiles` (152 kB).

### What this assessment did not do

- No code ran in a browser, and no offline test was done.
- No build was made; the sizes come from the existing `dist`.
- Stitch wasn't checked for screens.
- Library versions (`vite-plugin-pwa` support for Vite 8, the per-query persister's status) and the browser facts in §7 were not checked against current docs. All of these are Phase 1 checks.
