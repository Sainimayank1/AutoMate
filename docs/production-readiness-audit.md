# AutoMate: production-readiness audit

|                      |                                                                                                                                                                                                                                                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Date                 | 09/12/2026                                                                                                                                                                                                                                                                                                                                             |
| Code audited         | `main` at `72d6920` (Merge pull request #28), read from a clean worktree                                                                                                                                                                                                                                                                               |
| Hosted setup audited | `production` at `bc5b2f2` (main plus `render.yaml`, `functions/`, `docs/architecture/deployment.md`)                                                                                                                                                                                                                                                   |
| Method               | Read-only. Six parallel reviews: two on module completeness, one each on security, database and data integrity, performance/reliability/operations, and UX/release. The lead reviewer re-checked every finding marked **Verified**. The project's own checks were run in a scratch worktree, and CI and live-deployment evidence was read from GitHub. |
| Earlier work         | Security audit run-1 (30/11/2026, commit `f7c55af`, outside the repo). Its findings were re-checked against `main` (§5.1).                                                                                                                                                                                                                             |
| Changes made         | None to code, configuration, dependencies, migrations, workflows or deployment. This file is the only output.                                                                                                                                                                                                                                          |

**How to read the findings.** Severity is CRITICAL / HIGH / MEDIUM / LOW / INFO. Priority is P0 (must fix before production), P1 (before public launch), P2 (soon after launch) and P3 (later). **Verified** means the lead reviewer read the code path, or ran it, and confirmed the problem. **Reviewer** means one review reported it with file and line evidence, but the lead did not re-trace it. Paths are relative to the repository root. Line numbers refer to `72d6920`.

---

## 1. Executive summary

**Overall score: 64 / 100.** That is the top of the "development stage" band and one point below "beta-ready".

**Final verdict: NO-GO** for a public production launch today. The score alone would be close to beta level, but four blockers decide the verdict:

1. **Account takeover during sign-up (SEC-1, HIGH, Verified).** Anyone who registers the same email while its owner is verifying can set the password the account ends up with.
2. **Renewing a document permanently deletes the previous certificate and its files (DATA-1, HIGH, Verified).** The files are removed from storage too.
3. **The Terms of Service and Privacy Policy that sign-up asks users to accept don't exist (UX-1, CRITICAL for launch, Verified).** In addition, the fuel form records precise location without asking (UX-2).
4. **On the hosted free plan, opening the app after it has been idle signs users out, and can revoke their session (REL-1, HIGH, Verified).** The hosted API takes 70–101 s to answer after it has been idle (measured from the live dispatch runs), and the web client gives up after 15 s.

After the P0 list in §10 is done, the verdict becomes **CONDITIONAL GO for an invite-only beta**. A public launch needs the P1 list.

**Biggest strengths**

- **Feature depth.** 15 of the 20 audited areas are complete or mostly complete, traced from UI to API to database. Only the AI assistant (dropped by decision) and Fuel Station Intelligence (still on a branch) are missing.
- **Authorization.**
  - No IDOR was found in any module: every read or write by id goes through an owner-scoped lookup or `lockOwned`.
  - There is no mass assignment.
  - A global Zod validation pipe is backed by 127 shared DTOs, and every id goes through `ParseUUIDPipe`.
- **Money and maths.**
  - Amounts use `Decimal(12,2)` and decimal.js.
  - Database CHECK constraints protect the money shape.
  - Mileage follows the full-tank rule.
  - Loan principal stays out of ownership cost.
  - Maintenance is due on time or distance, whichever comes first.
  - All of this is unit tested.
- **Quality gates.** Strict TypeScript, clean lint and format, and these tests:
  - 326 API unit tests and 23 API end-to-end files against a real Postgres;
  - 381 web tests and 6 Playwright specs;
  - Gitleaks, CodeQL and dependency review on every push.

  All of them passed on this exact commit.

- **Run-1 follow-through.** 10 of the 13 run-1 items are fixed, 2 are partially fixed and 1 can't be checked on `main`.

**Biggest risks**

- The four blockers above.
- **No error tracking, alerting or uptime monitor** (OPS-1). An outage is noticed only when a user complains.
- **One sleeping free instance** with a default 10-connection database pool, no connection or query timeouts (REL-2), and a notification bell that rebuilds each user's inbox every minute (PERF-1).
- **Scheduled reminders depend on a GitHub cron** that fired 2–4 times a day instead of 24 in the last four days (REL-4).
- **Several data-integrity gaps** in fuel odometer checks, duplicate saves, restore/transfer and partial updates (§6).

**Estimated work remaining**

| Scope   | Effort                                                                                                                                        |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| P0      | About 6–9 developer-days, plus legal drafting and review of the Terms and Privacy Policy, plus a few hours of maintainer configuration checks |
| P1      | About 3–4 developer-weeks                                                                                                                     |
| P2 / P3 | Ongoing                                                                                                                                       |

These are estimates from the code, not commitments.

---

## 2. Architecture overview

### 2.1 Stack (versions from `package.json` files on `main`)

| Layer    | Technology                                                                                                                                                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monorepo | pnpm 12.15 workspaces (`apps/api`, `apps/web`, `packages/shared`), Node ≥ 24, TypeScript ~6.0.3 strict                                                                                                                                      |
| Web      | React 19.3, Vite 8.4, React Router 8.5, TanStack Query 5.108, TanStack Table 9.3, React Hook Form 7.92 + Zod 4.6, Axios 1.21, Zustand 5.1, Tailwind 4.3 + shadcn/ui, Recharts 3.11, Leaflet 1.9.4, onnxruntime-web 1.31 (OCR on the device) |
| API      | NestJS 11.2, Prisma 7.10 (`prisma-client` generator, `@prisma/adapter-pg`), PostgreSQL, JWT (HS256) + Passport, argon2id, @nestjs/throttler 6.8, pino-http 11, helmet, web-push 4.0, sharp 0.35, nestjs-zod                                 |
| Shared   | Zod schemas, types, enums, constants and the OBD code library                                                                                                                                                                               |
| Database | PostgreSQL: 38 models, 38 enums, 37 migrations                                                                                                                                                                                              |
| Tests    | Vitest 5.1 (API unit + end-to-end, web), Playwright 1.65 (browser)                                                                                                                                                                          |

### 2.2 Components and hosting

```
Browser (React SPA, PWA manifest, push-only service worker)
   │  static files                              │  /api/v1/*
   ▼                                            ▼
Cloudflare Pages ─── optional Pages Function proxy ──► Render web service (free, Singapore)
 (production branch:   (functions/api/[[path]].ts,      NestJS API, one instance, sleeps after
  _headers, _redirects)  adds x-proxy-secret +           15 idle minutes; start = prisma migrate
                         x-client-ip)                    deploy && prisma db seed && node dist/main.js
                                                           │
           ┌───────────────┬───────────────┬──────────────┼───────────────┬──────────────────┐
           ▼               ▼               ▼              ▼               ▼                  ▼
     Neon Postgres   Cloudflare R2    Resend email    Web Push        Nominatim / OSRM    HIBP range API
     (pooled URL)    (S3 API, signed  (codes, reset,  services (FCM,  (defaults: public   (k-anonymous
                     PUT/GET links)   digest)         Mozilla, Apple, demo servers)       password check)
                                                      Microsoft)

GitHub Actions: CI (checks, browser, docker) and Security on main + production;
"Push reminders" cron (notify.yml) → POST /api/v1/internal/notifications/dispatch (Bearer secret)
Map tiles: browser → tile.openstreetmap.org unless VITE_MAP_TILE_URL is set
Self-hosting alternative: docker-compose.prod.yml (Postgres, API, web, Caddy, local file storage)
```

| Concern         | Implementation                                                                                                                                                                                                                               | Evidence                                                                                                                |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Authentication  | Email + password (argon2id). Email verified by a 6-digit code. Access token kept in memory (2 h). 30-day httpOnly refresh cookie scoped to `/auth`, rotated on each use, with reuse detection. Server sessions are checked on every request. | `apps/api/src/modules/auth/*`, `apps/web/src/lib/api-client.ts`                                                         |
| Authorization   | Global `JwtAuthGuard` (`@Public` opts out). Every service scopes queries by `userId`, and vehicles go through `findOwned`/`lockOwned`.                                                                                                       | `apps/api/src/app.module.ts:84-85`, `apps/api/src/modules/vehicles/vehicles.service.ts:134-151`                         |
| Background work | No queue or worker. An external hourly POST runs push dispatch and the daily email digest. A storage sweep runs at start-up and after uploads.                                                                                               | `.github/workflows/notify.yml`, `apps/api/src/modules/notifications/*`, `apps/api/src/storage/storage-sweep.service.ts` |
| File storage    | R2/S3 through signed links, or local disk behind signed grants. Confirm checks size and magic bytes and makes a thumbnail. Delete triggers queue storage keys for removal.                                                                   | `apps/api/src/storage/*`, `apps/api/src/modules/documents/documents.service.ts:228-284`                                 |
| Email           | Resend in production, a local file provider in development. Unsubscribe tokens and List-Unsubscribe headers.                                                                                                                                 | `apps/api/src/email/*`                                                                                                  |
| Notifications   | An inbox derived from the records (8 sources), user reminders, Web Push with quiet hours, a daily digest and a private ICS calendar feed.                                                                                                    | `apps/api/src/modules/notifications/*`, `apps/api/src/modules/calendar/*`                                               |
| Configuration   | Env vars validated by Zod at boot. Production rejects a `*` CORS origin and turns Swagger off.                                                                                                                                               | `apps/api/src/config/env.validation.ts`                                                                                 |

### 2.3 How a normal request travels

Take a signed-in user saving a fill-up:

1. **Web form.** `fuel-form` validates with the shared Zod schema through React Hook Form. The feature hook calls `fuelService`, which calls the central Axios client (`apps/web/src/lib/api-client.ts`). The client adds the in-memory bearer token and has a 15 s timeout. On a 401 it refreshes once through `/auth/refresh` and retries.
2. **Pages.** Cloudflare Pages serves the SPA. API calls go to `VITE_API_BASE_URL`, either directly to Render or through the Pages Function proxy.
3. **API middleware** (`apps/api/src/app.setup.ts`), in this order:
   - request id (`x-request-id`)
   - `trust proxy`
   - proxy client IP (only with a valid `PROXY_SECRET`)
   - helmet
   - cookie parser
   - JSON body parser (100 kB; 10 MB only for a signed-in restore; `inflate: false`)
   - CORS allowlist
4. **Guards.** `ThrottlerGuard` (120/min per IP by default, tighter on credential routes) runs first, then `JwtAuthGuard` (signature, issuer, audience and a live session).
5. **Pipe.** A global `ZodValidationPipe` checks the shared DTO.
6. **Controller to service.** `FuelService.insert` opens a transaction, locks the vehicle row (`SELECT … FOR UPDATE`) and checks odometer order. It then creates the fill-up, syncs its linked expense (`@@unique([source, sourceId])`) and raises the vehicle odometer. The transaction commits.
7. **Response.** `ResponseEnvelopeInterceptor` wraps the result as `{ success, data, message, meta }`. Errors go through `AllExceptionsFilter`, which returns one envelope with the `requestId` and generic 5xx text. pino-http logs the request.
8. **Web.** TanStack Query invalidates the fuel, expense and dashboard keys and refetches. Numbers are shown with `utils/format.ts` in the account's currency, units and date format.

---

## 3. Module-by-module status

"Feature status" uses the brief's scale. "Production status" is what still stands between the module and production.

| #   | Module                    | Frontend                                                                                           | Backend                                                       | Database                                                               | Validation (web / API)                         | Feature status                | Production status                                                                                                                                                         |
| --- | ------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Dashboard                 | Hero, action centre, metrics, insights, activity, edit mode with drag and drop                     | `/dashboard` overview, activity, layout, dismissals           | `UserPreference` layout and dismissals                                 | Shared layout and period schemas               | **COMPLETE**                  | Ready. Overview fan-out adds to pool pressure (REL-2).                                                                                                                    |
| 2   | Garage / vehicles         | Wizard, edit, details, archive, delete by typing the plate, photo, transfers                       | 7 routes, owner locks                                         | `Vehicle`, photo as `Attachment`                                       | `createVehicleSchema` on both sides            | **MOSTLY COMPLETE**           | No full vehicle-history view. Indian-format plates only, which blocks new or temporary-number cars (UX-6). The odometer can be lowered (DATA-11).                         |
| 3   | Fuel                      | Add/edit with on-device OCR, history (search, filter, pager), summary, mileage chart               | 6 routes, full-tank engine, linked expense                    | `FuelEntry` + `Expense` link                                           | Shared schema on both sides                    | **MOSTLY COMPLETE**           | Fix the odometer check (DATA-3), duplicate saves (DATA-4) and automatic location (UX-2). Receipts can't be reached from Fuel.                                             |
| 4   | Expenses                  | Overview, transactions, categories, recurring, loans, budgets, ownership, insights, import, report | 5 controllers (~40 routes)                                    | `Expense`, `RecurringExpense`, `VehicleLoan`, `ExpenseBudget` and more | Shared schemas on both sides                   | **COMPLETE**                  | Loan summary double-counts in restore/transfer cases (DATA-6). Recurring schedules and loans have no client id (DATA-4).                                                  |
| 5   | Maintenance               | 22 routes: schedules, records, parts, inspections, workshops, planner, templates                   | 5 controllers (~40 routes)                                    | Schedule, Record, Item, Component, Event, Inspection, Provider         | Shared schemas on both sides                   | **COMPLETE**                  | Restore/transfer loses the links to completions (DATA-5). Detail pages show "not found" for any error (REL-5).                                                            |
| 6   | Service history           | Records list, history and analytics in Maintenance                                                 | Service records API                                           | `ServiceRecord`, `ServiceRecordItem`                                   | Shared schemas                                 | **COMPLETE**                  | As Maintenance.                                                                                                                                                           |
| 7   | Documents                 | Vault, form, details, renew, attachments panel                                                     | documents, attachments, trip-attachments                      | `Document`, `DocumentFile`, `Attachment` + orphan triggers             | Both                                           | **MOSTLY COMPLETE**           | **Renewal deletes the old certificate (DATA-1, P0).** No client id (DATA-4).                                                                                              |
| 8   | Trips                     | 15 routes: recording, history, costs, maps, planner, road trips, import/export                     | trips, plans, costs, attachments, geocode                     | `Trip`, `TripStop`, `TripCost` and more                                | Both                                           | **MOSTLY COMPLETE**           | Public demo map services by default (REL-11). Works without them (manual distance).                                                                                       |
| 9   | Analytics & reports       | `/analytics` fleet TCO, printable expense report                                                   | `GET /analytics/overview`                                     | Reuses Expenses and Fuel                                               | API query schema                               | **MOSTLY COMPLETE**           | Per-module tabs, comparison and fleet PDF/CSV are documented as not built. Counts only the first 100 vehicles.                                                            |
| 10  | AI car assistant          | None                                                                                               | None                                                          | None                                                                   | n/a                                            | **NOT IMPLEMENTED**           | Dropped on purpose (`docs/MODULES.md`, M9). The UI does not suggest it ("rules, not AI").                                                                                 |
| 11  | Notifications & reminders | Inbox, bell, reminders, details                                                                    | 5 controllers, dispatch                                       | `Notification`, `Reminder`, `PushSubscription`, `EmailDigest`          | Both                                           | **COMPLETE**                  | Unreliable trigger and push double-send risk (REL-4). Bell load (PERF-1). Month-end drift on repeating reminders (DATA-14).                                               |
| 12  | Settings                  | Profile and photo, preferences, reminder switches, password, devices, delete account               | 14 endpoints                                                  | `UserPreference`, `Session`, `AvatarUpload`                            | Shared schemas                                 | **COMPLETE**                  | Reset links survive a password change (SEC-9).                                                                                                                            |
| 13  | Regional preferences      | Regional card with preview, one formatter                                                          | `RegionalService` used by 29 services                         | `UserPreference` regional columns                                      | `updatePreferencesSchema`                      | **MOSTLY COMPLETE**           | India-only leftovers: plate format, rupee-sized insight thresholds, hardcoded `en-IN` names.                                                                              |
| 14  | Calendar feed             | Settings link                                                                                      | ICS controller, hashed token, `no-store`                      | Token on the preference row                                            | Token format check                             | **COMPLETE**                  | Reads 100 rows per source. 30/min per IP may refuse calendar providers that fetch from shared IPs at scale.                                                               |
| 15  | Email reminders           | Settings switches, unsubscribe page                                                                | Digest service with a per-day claim and the account time zone | `EmailDigest`                                                          | n/a                                            | **COMPLETE**                  | Depends on the dispatch trigger (REL-4) and Resend (REL-6).                                                                                                               |
| 16  | Quick actions             | Hero actions, quick-add links, return to the link after sign-in                                    | Reuses module endpoints                                       | n/a                                                                    | n/a                                            | **MOSTLY COMPLETE**           | The link is lost through register or verify. "Log maintenance" creates a manual expense, not a service record.                                                            |
| 17  | OBD diagnostics           | 5 routes; Web Bluetooth / Web Serial; dev-only simulator                                           | Scans CRUD, codes                                             | `DiagnosticScan`, `ScanCode`                                           | Both                                           | **COMPLETE**                  | Read-only allowlist (never sends service 04). Chromium only, with a clear unsupported message. Real adapters: NOT VERIFIED.                                               |
| 18  | Fuel station intelligence | Free-text station name with 12 recent suggestions only                                             | None                                                          | `stationName` text                                                     | n/a                                            | **NOT IMPLEMENTED on `main`** | Phase 1 (fill-up map) is on `feat/fuel-station-map` (commits `8d8db8c`, `3e00059`), not merged. Don't advertise it.                                                       |
| 19  | Authentication & account  | Login, register, verify, forgot, reset, unsubscribe, Settings dialogs                              | 9 auth routes + settings                                      | `User`, `Session`, `AuthCode`                                          | Shared schemas                                 | **COMPLETE (feature)**        | **Account takeover at sign-up (SEC-1, P0).** Email bombing (SEC-2). Production can start without an email provider (REL-10).                                              |
| 20  | Import / export / backup  | Backup page, restore card, CSV exports, Garage transfer                                            | backup, transfers                                             | `VehicleTransfer` + module models                                      | `restoreBackupSchema` + per-row module schemas | **MOSTLY COMPLETE**           | Reminders, linked-expense refunds and some history are not backed up while the UI says "Everything" (DATA-8). Restore/transfer integrity issues (DATA-5, DATA-6, DATA-7). |

**Mobile.** Every module uses one `AppShell` with a bottom nav on phones, safe-area padding and 40 px controls. Responsive behaviour was judged from Tailwind classes only. Nothing was rendered on a device (NOT VERIFIED).

---

## 4. Readiness scorecard

| Category                     |   Weight | Score |  Weighted | Why                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------- | -------: | ----: | --------: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Functional completeness      |      20% |    82 |      16.4 | 15 of 20 areas complete or mostly complete. The AI assistant was dropped by decision. Station intelligence is unmerged. Gaps: fuel receipts, vehicle history view, partial fuel analytics.                                                                                                                                                            |
| Security                     |      20% |    60 |      12.0 | **Strengths:** no IDOR, no mass assignment, validation everywhere, rotation with reuse detection, helmet, a strict CORS allowlist, run-1 mostly fixed. **But:** a HIGH account takeover (SEC-1), anonymous email bombing (SEC-2), several MEDIUM resource-exhaustion paths, the proxy secret in logs, and no CSP.                                     |
| Database & data integrity    |      10% |    68 |       6.8 | **Strengths:** Decimal money, CHECK constraints, vehicle-row locks, idempotent expense/trip creates, complete cascades with storage triggers. **But:** document renewal data loss (DATA-1), partial updates applying defaults (DATA-2), the fuel odometer gap, duplicate fill-ups, and restore/transfer integrity.                                    |
| Reliability & error handling |      10% |    55 |       5.5 | **Strengths:** one error envelope, per-section isolation on the dashboard and inbox, graceful map/HIBP failure. **But:** idle sign-out (REL-1), no pool or statement timeouts (REL-2), long operations past the 15 s timeout, an unreliable dispatch trigger, no email retry.                                                                         |
| Performance & scalability    |      10% |    65 |       6.5 | **Strengths:** every route lazy-loaded (258 chunks, 268 KB gzip entry), the OCR model loads only on the first scan, the pagination rule followed, indexes on the hot lists. **But:** the bell sync every minute (PERF-1), whole-history loads, argon2 at 64 MiB on a small instance, and in-memory state that blocks a second instance.               |
| Testing & code quality       |      10% |    85 |       8.5 | Strict TypeScript, lint, format and 700+ unit/end-to-end tests that check behaviour (money to the paisa, idempotency, ownership 404s), all green in CI on this commit. **Gaps:** no test for SEC-1, renewal save, partial PATCH or a fuel odometer clash with other modules; one test flaky under CPU load; no load tests.                            |
| Deployment & DevOps          |      10% |    50 |       5.0 | **Strengths:** CI gates on main and production; the Docker production stack is started in CI; the hosted API works (verified through dispatch runs). **But:** a sleeping free instance with a 70–101 s wake, migrations and seed on every start over the pooled URL, no staging, no documented rollback, an unreliable scheduler, unverified backups. |
| Monitoring & operations      |       5% |    25 |      1.25 | Structured pino logs and request ids only. No error tracking, alerting, uptime monitor, metrics or security-event log.                                                                                                                                                                                                                                |
| UX & release readiness       |       5% |    50 |       2.5 | **Strengths:** states, confirmations and design-token discipline (0 raw colours). **But:** no Terms or Privacy Policy, no support contact, location captured without consent, accessibility gaps (`aria-describedby`, skip link, some contrast).                                                                                                      |
| **Total**                    | **100%** |       | **64.45** | **64 / 100: "Development stage", one point below "Beta-ready"**                                                                                                                                                                                                                                                                                       |

**Critical blockers (they override the score):** SEC-1, DATA-1, UX-1 (with UX-2), REL-1. See §10 P0.

**Unverified areas that could move the score:**

- Production configuration on Render: `TRUST_PROXY`, `PROXY_SECRET`, `EMAIL_PROVIDER`, `GEOCODER_URL`/`ROUTER_URL`.
- R2 bucket privacy and CORS.
- Neon backup window.
- Resend plan quota.
- Real ELM327 hardware.
- Mobile rendering.
- Screen-reader behaviour.

---

## 5. Critical security findings

### 5.1 Run-1 findings re-checked on `main`

| ID  | Title                                                  | Status now                  | Evidence                                                                                                                                                       |
| --- | ------------------------------------------------------ | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | Restore re-reads the fuel history for every fill-up    | **Fixed**                   | `apps/api/src/modules/fuel/fuel.service.ts:116-128` (`insert` without re-read), `apps/api/src/modules/backup/backup.service.ts:1182-1188`                      |
| C2  | Anonymous compressed restore body inflated before auth | **Fixed**                   | `inflate: false` on both parsers. The 10 MB body is accepted only for a signed-in restore (`apps/api/src/app.setup.ts:39-63`).                                 |
| C3  | Push dispatch without a per-endpoint timeout           | **Partly fixed**            | 10 s deadline per socket, 10 devices per user, no overlapping runs (`push.service.ts:29-51,117-125`). Still one serial run with no total budget (REL-4).       |
| C4  | Transfer to whoever holds an unverified email          | **Fixed**                   | One-time 8-character code; sign-in requires a verified email (`transfers.service.ts:182-196`, `auth.service.ts:148-156`)                                       |
| C5  | Avatar upload slots not recorded                       | **Fixed**                   | `avatar_uploads` table + delete trigger (`migrations/20261130170100_add_avatar_uploads`)                                                                       |
| C6  | Routing cap bypassed through trip/plan writes          | **Fixed**                   | Shared bucket with a body check (`common/decorators/uses-routing.decorator.ts:15-46`)                                                                          |
| C7  | Recent searches survive logout                         | **Fixed**                   | `apps/web/src/stores/session-store.ts:20-35`                                                                                                                   |
| C8  | A failed sign-out leaves the session working           | **Fixed**                   | `auth.controller.ts:148`, `apps/web/src/features/auth/hooks/use-auth.ts:87-100`                                                                                |
| C9  | Device sign-out leaves its push subscription           | **Fixed**                   | `session_id` FK with `ON DELETE CASCADE` (`migrations/20261130170000_bind_push_to_session`)                                                                    |
| N1  | Transfer copy buffers whole objects                    | **Fixed**                   | Range read capped at the document size limit (`bucket-storage.provider.ts:70-85`)                                                                              |
| N2  | Presigned PUT still works after confirm                | **Partly fixed**            | Type and length are signed. The payload isn't, so the link can overwrite a confirmed object with same-length bytes for 10 minutes (only the user's own files). |
| N3  | Push endpoint SSRF                                     | **Fixed**                   | https on 4 push-service host suffixes only, no port or userinfo (`packages/shared/src/notifications/notification.schema.ts:199-219`)                           |
| N4  | Render rate limit keyed on an X-Forwarded-For position | **Not checkable on `main`** | `TRUST_PROXY` defaults to 0 (`env.validation.ts:42`). The Render value lives in the dashboard and on `production`. See DEP-6.                                  |

### 5.2 Findings

**SEC-1 · HIGH · P0 · Verified: re-registering an email takes over the account while its owner verifies it**

- **Where:**
  - `apps/api/src/modules/auth/auth.service.ts:103-117` (register replaces an unverified account)
  - `apps/api/src/modules/users/users.service.ts:61-66` (`replaceUnverified` swaps `passwordHash`)
  - `apps/api/src/modules/auth/auth-codes.service.ts:140-160` (inside the resend cooldown no new code is issued, so the existing code stays valid)
  - `auth.service.ts:120-131` (verify takes only the email and the code)
- **Problem:** The code proves who reads the inbox, but the password that gets verified belongs to whoever registered last. Here is how it plays out:
  1. The victim registers and gets code C.
  2. The attacker registers the same email with their own password.
  3. The victim types C (or the newer code that also reaches their inbox), and the account is verified and signed in, carrying the attacker's password.
  4. The attacker logs in with the victim's email.
- **Impact:**
  - The attacker can read everything the victim adds: vehicles, registration numbers, loans, documents, locations.
  - Changing the email needs only the password plus a code to the _new_ address, so the attacker can then move the account to their own inbox and shut out the owner's password reset.
  - A loop that re-registers a list of target emails makes the timing easy.
- **Fix:**
  - Bind verification to the registration: verify-email must also present the password (checked against the current hash), or a registration nonce that `replaceUnverified` rotates.
  - Revoke open `VERIFY_EMAIL` codes in `replaceUnverified`.
  - Add an end-to-end test of this exact sequence.
- **Complexity:** S.

**SEC-2 · MEDIUM · P1 · Reviewer: anonymous email sending has no per-address or global budget**

- **Where:** `auth.service.ts:109-116`; `apps/api/src/email/email.service.ts` (`accountExists`); `apps/api/src/modules/auth/auth.constants.ts:22` (10/min per IP is the only limit).
- **Problem:** Registering an already-verified address emails its owner every time, with no cooldown. Every new address gets a code.
- **Impact:**
  - One IP can mail-bomb one person with about 14,000 messages a day.
  - The same traffic drains the Resend quota or gets the domain suspended, and then verification and reset emails stop for every user.
- **Fix:** A cooldown per address on `accountExists`, a global daily send budget with an alert, and a CAPTCHA (Cloudflare Turnstile is free) on register, resend and forgot-password.
- **Complexity:** S–M.

**SEC-3 · MEDIUM (self-host) · P1 · Reviewer: a local-storage download can crash the API**

- **Where:** `apps/api/src/storage/local-storage.controller.ts:78` (`local.read(key).pipe(res)`), `local-storage.provider.ts:127-128`.
- **Problem:** The read stream has no `error` listener. If a file disappears between the size check and the open (a delete or the sweep), Node exits on the unhandled ENOENT. An aborted download also leaks the file descriptor.
- **Impact:** Any signed-in user can take down a Docker self-hosted instance, where local storage is the default (`docker-compose.prod.yml:64`). Does not apply to R2.
- **Fix:** `stream.pipeline(read, res, cb)`, mapping errors to 404 or 500.
- **Complexity:** S.

**SEC-4 · MEDIUM · P1 · Reviewer: import previews and restores hold database connections and vehicle locks for up to 60 s**

- **Where:**
  - `apps/api/src/modules/trips/trip-import.service.ts:102-126` (preview does every write and then rolls back)
  - `apps/api/src/modules/expenses/expense-import.service.ts:79-85`
  - `backup.service.ts:1278-1287`
  - pool of 10 (`apps/api/src/database/prisma.service.ts:16`)
- **Impact:** About 10 parallel previews from one account occupy the whole pool, and the API stalls for everyone. The previews are limited only by the global 120/min.
- **Fix:** An in-memory dry run for previews, one import or restore at a time per user, a route throttle and an explicit pool size (REL-2).
- **Complexity:** M.

**SEC-5 · MEDIUM (self-host) / LOW (R2) · P1 · Reviewer: unconfirmed upload slots are unlimited**

- **Where:** `documents.service.ts:229-253`, `attachments.service.ts:84-90` (counts confirmed files only), vehicle photo (no count). The sweep clears unconfirmed files only after 24 h (`storage-sweep.service.ts:8,51-61`).
- **Impact:** Roughly 1.2 GB a minute per IP can be written. On a self-hosted server that fills the disk Postgres shares; on R2 it adds storage cost.
- **Fix:** Count pending slots per user at announce (trip attachments already do), plus a per-user byte quota.
- **Complexity:** S.

**SEC-6 · MEDIUM (when the Pages proxy is used) · P0 · Verified: the proxy secret is written to the request log**

- **Where:** `apps/api/src/config/logger.config.ts:6-20` redacts only `authorization` and `cookie`. pino-http logs all request headers. The proxy sends `x-proxy-secret` (`apps/api/src/common/middleware/proxy-client-ip.middleware.ts:6`).
- **Impact:** Anyone who can read the Render logs or a log drain learns `PROXY_SECRET`. With it they can forge `x-client-ip` and get past every per-IP limit (login, register, the email budget).
- **Fix:** Add `req.headers["x-proxy-secret"]` to `REDACT_PATHS`, then rotate the secret in Render and in Pages.
- **Complexity:** S.

**SEC-7 · LOW · P2 · Reviewer: parallel guesses get past the 5-try code limit**

- **Where:** `auth-codes.service.ts:74-101` (attempts are read once, then compared).
- **Fix:** Increment attempts atomically (`updateMany … where attempts < 5`) before comparing.
- **Complexity:** S.

**SEC-8 · LOW · P1 · Reviewer: password step-up routes have no credential throttle**

- **Where:** `apps/api/src/modules/settings/settings.controller.ts:155,168` (delete account and change password: 120/min, each an argon2 hash at 64 MiB).
- **Impact:** A stolen access token can guess the password 12× faster than through login, and floods tie up the libuv pool.
- **Fix:** `@Throttle(CREDENTIALS_RATE_LIMIT)` keyed per user.
- **Complexity:** S.

**SEC-9 · LOW · P1 · Reviewer: open password-reset links survive a password or email change**

- **Where:** `revoke(…, "RESET_PASSWORD")` is called only at `auth.service.ts:269`. It is missing from `settings.service.ts:135-158,305-334`.
- **Fix:** Revoke open codes in both flows.
- **Complexity:** S.

**SEC-10 · LOW · P2 · Reviewer: two ways to tell whether an account exists**

- **Where:** `settings.service.ts:117-119` (email change returns 409 "account exists"), and verify-email's "N tries left" appears only for unverified accounts.
- **Fix:** Give the same answer as for a free address and email the owner instead.
- **Complexity:** S.

**SEC-11 · LOW · P2 · Reviewer: no Content-Security-Policy on the web app**

- **Status (10/12/2026):** CSP added as a meta tag in the built `index.html` (offline phase 8; `docs/architecture/security.md`). HSTS in Caddy is still open.

- **Where:** `apps/web/public/_headers:2-6`, `deploy/Caddyfile:8-14`.
- **Impact:** A future XSS could read the in-memory access token. React escaping keeps today's risk low.
- **Fix:** A strict CSP (`script-src 'self' 'wasm-unsafe-eval'`, allowlists for `connect-src` and `img-src`, `frame-ancestors 'none'`), plus HSTS in Caddy.
- **Complexity:** M.

**SEC-12 · LOW · P2 · Reviewer: transfer offers let any account write into another person's inbox**

- **Where:** `apps/api/src/modules/transfers/transfers.service.ts:61-96` (no cap per sender or recipient). Each offer becomes a HIGH-priority inbox item, a push and a digest line.
- **Fix:** Cap open offers per sender and per recipient address.
- **Complexity:** S.

**SEC-13 · LOW · P2 · Reviewer: `GET /search` has no upper bound on `page`**

- **Where:** `packages/shared/src/common/pagination.ts:11`, `apps/api/src/modules/search/search.service.ts:34-42` (`take = page × pageSize` from 8 tables).
- **Fix:** Cap the page for search.
- **Complexity:** S.

**SEC-14 · LOW (privacy/DPDP) · P1 · Reviewer: a deleted account's attachments, trip files and photos can stay in storage indefinitely**

- **Where:** The sweep runs only at start-up and after an upload announce (`storage-sweep.service.ts:35-49`).
- **Fix:** Run the sweep on a timer or right after deletes.
- **Complexity:** S.

**SEC-15 · LOW · P2 · Reviewer: `GET /health` is public, unthrottled and queries the database**

- **Where:** `apps/api/src/health/health.controller.ts:18-41`.
- **Impact:** A flood keeps Neon compute awake (cost) and holds pool connections.
- **Fix:** Throttle it, and point external monitors at `/health/live`.
- **Complexity:** S.

**SEC-16 · MEDIUM (privacy) · P0, part of the privacy pack · Verified: precise location is captured automatically and sent to public OSM services**

- **Where:**
  - Coordinates are stored at 6 decimal places (`apps/api/prisma/schema.prisma:330-331,1106-1109,1194-1195`).
  - The fuel form calls `getCurrentPosition(enableHighAccuracy)` when it opens (`apps/web/src/features/fuel/components/location-field.tsx:22-39`).
  - Reverse geocoding uses public Nominatim by default (`env.validation.ts:66-74`); tiles come from `tile.openstreetmap.org` (`apps/web/src/features/trips/components/trip-map.tsx:10`).
- **Impact:** Home, work and route locations are collected without notice and shared with third parties. This is a notice and consent problem under India's DPDP Act (to be confirmed by counsel).
- **Fix:**
  - Make location opt-in (UX-2).
  - Round coordinates to about 4 decimals for reverse lookups.
  - List the processors in the Privacy Policy.
  - Set the providers explicitly in production (REL-11).
- **Complexity:** S.

**SEC-17 · LOW · P2 · Reviewer: `deploy/backup.sh` leaves plaintext dumps on the same host**

- **Where:** `deploy/backup.sh:10,15-21` (`mkdir` before `umask 077`; no `pipefail`; no restore check; no off-site copy).
- **Fix:** Set the umask first, add `set -o pipefail` and a `pg_restore --list` check, encrypt the dump and copy it off the host.
- **Complexity:** S.

**SEC-18 · LOW · P2 · Verified (pnpm audit): dependency advisories**

- **Findings:**
  - `effect ≤ 3.22.0` (HIGH, ReDoS in `Schema.TemplateLiteral`), reached through `prisma → @prisma/config`. It is only used to parse Prisma's own config, never user input, so the practical risk is low.
  - `minimatch 11.0.6–11.0.9` (LOW), through the `shadcn` CLI, development only.
- **Fix:** Update when Prisma ships a fixed range; Dependabot already watches.
- **Complexity:** S.

**INFO (Reviewer):**

- **Logs and keys:**
  - Local-storage grant tokens appear in logged URLs: `maskSecretPath` covers only calendar and unsubscribe.
  - `JWT_ACCESS_SECRET` also keys OTP HMACs and storage grants, so rotating it voids every open code and link.
- **Stale comment:** `jwt.strategy.ts:20` says access tokens last 15 minutes; they last 2 h (`auth.constants.ts:9`).
- **Data and accounts:**
  - Accounts created before 01/12/2026 were marked verified in bulk.
  - The data export leaves out the profile, preferences, reminders, notifications and transfers, which matters for a data-access request.
- **Resource limits:**
  - web-push 4.0.0 reads push-service responses with no size cap, bounded only by the 10 s deadline.
  - sharp decodes images up to 60 MP inline during confirm.

### 5.3 Security controls verified as good

- **Authentication:**
  - argon2id, with a dummy hash so unknown emails take as long as wrong passwords.
  - HS256 pinned, with issuer and audience checks, and a live session checked on every request.
  - Atomic refresh rotation with reuse detection.
  - The refresh cookie is httpOnly, Secure in production and scoped to `/auth`.
  - `TrustedOriginGuard` protects the auth routes.
- **Codes and links:**
  - Reset links are 256-bit, hashed, single-use and last 30 minutes, with the token after `#`.
  - Codes are HMAC'd.
  - A password reset or change ends other sessions.
  - The HIBP check sends a 5-character prefix with padding and a 3 s timeout.
  - Calendar and unsubscribe tokens are 256-bit, hashed and masked in logs.
  - The dispatch secret is compared in constant time, and the route returns 404 when it isn't set.
- **Authorization and input:**
  - Ownership scoping in every module (no IDOR); `userId` is always set server-side.
  - A global Zod pipe, `ParseUUIDPipe` on ids, and raw SQL only as tagged `Prisma.sql` scoped by user.
  - helmet, the CORS allowlist (a wildcard is rejected in production), a 100 kB JSON limit, generic 5xx messages, and Swagger off in production.
- **Web:**
  - The sign-in return-to is not an open redirect (same-site paths from router state only).
  - The access token is kept in memory only.
  - CSV exports neutralise formulas.
  - Only `VITE_API_BASE_URL` and `VITE_MAP_TILE_URL` reach the bundle; a scan of the built bundle found no credential patterns.
- **Diagnostics:** OBD commands go through a read-only allowlist, so clearing codes can't be sent.
- **Repository:** No tracked `.env` files; Gitleaks scans the full history on main and production.

---

## 6. Data-integrity findings

**DATA-1 · HIGH · P0 · Verified: renewing a document destroys the previous certificate**

- **Where:**
  - `apps/web/src/features/documents/document-form-route.tsx:85-95` (renewal clears the number and dates)
  - `:150-160` (renewal starts with no files)
  - `:208-213` (it calls **update** on the same document)
  - `apps/api/src/modules/documents/documents.service.ts:196-215` (update deletes every file not in `fileIds` and removes it from storage)
- **Scenario:** A user taps Renew on last year's insurance and uploads the new policy. The old policy's number, dates and PDF are gone for good. If they save without uploading, the document has no file at all. The documentation never describes renewal this way, and saving a renewal is untested.
- **Fix:** Make renewal create a new document (copying type, vehicle and issuer) and keep the old one as an expired or archived record. Add a test.
- **Complexity:** M.

**DATA-2 · MEDIUM · P1 · Verified (executed): partial update schemas fill in defaults, so a partial PATCH overwrites stored values**

- **Where:**
  - `packages/shared/src/documents/document.schema.ts:103`
  - `packages/shared/src/expenses/recurring.schema.ts:101,204`
  - `packages/shared/src/expenses/budget.schema.ts:35`
- **Evidence:** Run against the built shared package:
  - `updateDocumentSchema.parse({})` → `{"reminderDays":[30,7,1],"fileIds":[]}`
  - `updateVehicleLoanSchema.parse({})` → `{"method":"REDUCING","reminderDays":3}`
  - `updateRecurringExpenseSchema.parse({})` → `{"reminderDays":3}`
- **Scenario:**
  - `PATCH /documents/:id {"notes":"…"}` deletes every attached file, including from storage.
  - `PATCH /vehicle-loans/:id {"lender":"…"}` turns a FLAT loan into REDUCING.
  - A budget PATCH resets its period to MONTH.

  This is latent today because the web always sends full forms. Any other API client, or a future form, would trigger it.

- **Fix:** Build update schemas from a base without defaults, and add a test that `parse({})` returns `{}`.
- **Complexity:** S.

**DATA-3 · MEDIUM · P1 · Verified: the fuel odometer check ignores the rest of the odometer history**

- **Where:**
  - `apps/api/src/modules/fuel/fuel.service.ts:224-255` (compares only with `tx.fuelEntry`)
  - Expenses, maintenance and trips use `OdometerHistoryService.around` (`apps/api/src/modules/vehicles/odometer-history.service.ts:12-36`)
- **Scenario:** A service on 10/12 at 20,000 km, then a fill-up on 12/12 at 19,000 km, is accepted silently. Three things then go wrong:
  - Later edits to the service record fail with a 409 that points at the fill-up.
  - A restore skips the service row.
  - A vehicle transfer, which is all-or-nothing, refuses to move the car.

  This breaks the "one consistent odometer history" rule in `CLAUDE.md`.

- **Fix:** Call `around()` from `FuelService` (excluding the fill's own linked expense) and keep the same-day fuel ordering.
- **Complexity:** S.

**DATA-4 · MEDIUM · P1 · Verified: retried saves create duplicates where there is no client id**

- **Where:**
  - Fuel: `apps/web/src/features/fuel/components/fuel-form-model.ts:56-57` (`.omit({ id: true })`), and `fuel.service.ts:104-128` has no "already saved" path.
  - Recurring schedules and loans have no id at all (`packages/shared/src/expenses/recurring.schema.ts`).
  - Documents: create takes no id.
  - Reminders: the API accepts an id but the web never sends one.
  - Expenses, trips and maintenance do it right (`apps/api/src/modules/expenses/expenses.service.ts:279-289`, `apps/web/src/features/expenses/new-expense-route.tsx:35-36`).
- **Scenario:** At the pump on a weak network, the save takes more than 15 s, the client times out, and the user taps Save again. The result is two fill-ups and two fuel expenses. Spend is doubled and the mileage sequence shifts, because equal odometer readings are allowed.
- **Fix:** Generate the id once per form (`useState(() => crypto.randomUUID())`), and on the API return the existing row for a repeated id owned by the user.
- **Complexity:** S.

**DATA-5 · MEDIUM · P1 · Verified (partly) / Reviewer: restore and vehicle transfer lose maintenance completion history**

- **Where:** `backup.service.ts:700-703,1262-1270` and `apps/api/src/modules/maintenance/maintenance.mapper.ts:79-99`. The restored schedule keeps its stored `lastDoneDate`/`lastDoneKm`, but service-record items lose their link to the schedule. Recreated schedules start from today and the current odometer (`maintenance.service.ts:228-236`).
- **Scenario:** Due status after a restore or transfer is computed from an older baseline (or from today), not from the latest service:
  - An overdue oil change can show as up to date.
  - A done one-time job can show as due again.
  - A buyer who receives the car through a transfer sees a false maintenance state.
- **Fix:** Export each schedule's latest completion per track and re-link items through a backup id.
- **Complexity:** M.

**DATA-6 · MEDIUM · P1 · Reviewer: loan "principal repaid / interest paid" can be double-counted**

- **Where:** `apps/api/src/modules/expenses/vehicle-loans.service.ts:296-338` (schedule rows before tracking starts are counted, and EMI expenses carrying `loanId` are counted again); restore at `backup.service.ts:1198-1204,1241-1247`.
- **Scenario:** After a restore or transfer, or when a past EMI is entered by hand, the loan details page shows repaid principal and interest roughly doubled.
- **Fix:** Exclude schedule rows that already have a loan expense, and recreate occurrences with `expenseId` on restore.
- **Complexity:** M.

**DATA-7 · MEDIUM · P2 · Reviewer: a vehicle transfer is not atomic**

- **Where:** `backup.service.ts:273-313,1143-1336`, `transfers.service.ts:126-140` (per-row transactions, undo in process, sender's vehicle not frozen).
- **Scenario:** A crash or redeploy mid-move leaves a partial vehicle with the recipient, or copies in both accounts while the transfer shows ACCEPTED. Fill-ups the sender adds during the move are lost.
- **Fix:** Freeze the sender's vehicle first, then run in one transaction or add a reconciliation job.
- **Complexity:** L.

**DATA-8 · MEDIUM · P1 · Verified (reminders) / Reviewer (rest): the backup misses data while the UI says "Everything"**

- **What is missing:**
  - The user's own reminders: the `Reminder` model is in no section of `packages/shared/src/backup/backup.schema.ts:25-38`, and `docs/architecture/backup.md:18` doesn't list them as excluded.
  - Refunds on linked fuel, service and trip expenses.
  - Component events.
  - Skipped or postponed occurrences.
- **UI text:** `apps/web/src/features/backup/route.tsx:294`.
- **Impact:** Restoring silently drops custom reminders, and the net spend comes back too high by the refunded amounts.
- **Fix:** Add a reminders section through `RemindersService.create`, export refunds under their source record, and list the remaining exclusions in the doc and the UI.
- **Complexity:** S–M.

**DATA-9 · LOW · P2 · Reviewer: editing a loan's first EMI date orphans the paid EMIs**

- **Where:** `vehicle-loans.service.ts:126-145`.
- **Problem:** Occurrences are keyed by date, so after the change the paid EMIs show as unpaid or overdue. Paying them again double-counts.
- **Fix:** Refuse the change once any EMI is paid, or remap by EMI number.
- **Complexity:** S.

**DATA-10 · LOW · P2 · Reviewer: deleting a full fill-up in the middle overstates mileage**

- **Where:** `apps/api/src/modules/fuel/fuel.calculations.ts:84-119`.
- **Scenario:** Full fills at 1,000, 1,400 (30 L) and 1,800 km (30 L). Deleting the middle one gives 26.67 km/L instead of 13.33.
- **Fix:** Mark the next fill `missedPrevious` (ask in the UI).
- **Complexity:** S.

**DATA-11 · LOW · P2 · Reviewer: a Garage edit can lower the odometer below recorded readings**

- **Where:** `apps/api/src/modules/vehicles/vehicles.service.ts:64-72` (warning only on the web).
- **Impact:** The distance track of maintenance due reads the vehicle's odometer, so an overdue service can be hidden.
- **Fix:** Check against `OdometerHistoryService.highest`.
- **Complexity:** S.

**DATA-12 · LOW · P2 · Reviewer: loan outstanding and flat-rate prepayment edge cases**

- **Where:** `vehicle-loans.service.ts:303,322`, `apps/api/src/modules/expenses/loan-schedule.ts:118-122,144-146`.
- **Problem:** Outstanding treats every EMI due by today as paid. A flat loan with a prepayment puts the remaining interest on the last EMI. Neither case is tested.
- **Complexity:** S.

**DATA-13 · LOW · P2 · Reviewer: monthly and yearly repeating reminders drift at month-end**

- **Where:** `packages/shared/src/notifications/notification.schema.ts:176-186`.
- **Problem:** The next date steps from the last stored date, so 31 Jan becomes 28 Feb and then the 28th of every month.
- **Fix:** Step from the original anchor day.
- **Complexity:** S.

**DATA-14 · LOW · P3 · Reviewer: FK columns without a leading index**

- **Columns:** `user_id` on several tables, `vehicle_id` on notifications, reminders, documents, recurring and loans, and `expenses.category_id`.
- **Impact:** Account and vehicle deletes scan these tables.
- **Fix:** Add the indexes with `CREATE INDEX CONCURRENTLY` as data grows.
- **Complexity:** S.

**INFO (Reviewer):**

- **Concurrency and enforcement:**
  - Only trips use an `updatedAt` precondition; other edits are last-writer-wins, which is not ready for offline sync.
  - Linked expenses and cross-table ownership are enforced in application code only (no FK).
  - The "overall" budget uniqueness relies on the app lock.
- **Migrations:** CHECKs and indexes are added without `NOT VALID`/`CONCURRENTLY` (fine at today's size). `20261204100000_widen_unit_precision` rewrites tables under ACCESS EXCLUSIVE.
- **Money and dates:**
  - FASTag top-ups and FASTag-paid tolls both count as spend; this needs a domain decision.
  - Linked fuel expense dates are frozen in the time zone in force when they were saved.

**Calculation verdicts**

| Calculation                                                        | Code                                                          | Tests                                                | Verdict                                                               |
| ------------------------------------------------------------------ | ------------------------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------------- |
| Full-tank mileage (partials, first fill, missed fill, fuel change) | `apps/api/src/modules/fuel/fuel.calculations.ts:57-122`       | `fuel.calculations.spec.ts:41-270`                   | Correct (edge case DATA-10)                                           |
| Fuel summary and month window                                      | `fuel.calculations.ts:130-243`                                | same spec                                            | Correct, in the account time zone                                     |
| Unit conversion                                                    | `packages/shared/src/settings/regional-units.ts:90-126`       | `regional-format.spec.ts`                            | Correct                                                               |
| Odometer consistency                                               | `odometer-history.service.ts`, `fuel.service.ts:220-255`      | `test/fuel.e2e-spec.ts:163`                          | **Risk** (DATA-3, DATA-11)                                            |
| Expense aggregation (refunds, principal, cost class)               | `expense-figures.service.ts:45-215`                           | `expense-summary.spec.ts`, end-to-end tests          | Correct                                                               |
| Shared split                                                       | `splitEqually`                                                | `expense-money.spec.ts`                              | Correct to the paisa                                                  |
| Ownership / TCO, depreciation                                      | `ownership.service.ts:79-133`, `depreciation.ts`              | `depreciation.spec.ts`, `test/ownership.e2e-spec.ts` | Correct                                                               |
| EMI amortisation                                                   | `loan-schedule.ts`                                            | `loan-schedule.spec.ts`                              | Correct; flat loan with prepayment untested (DATA-12)                 |
| Loan summary                                                       | `vehicle-loans.service.ts:290-338`                            | `recurring.e2e-spec.ts`                              | **Wrong in restore/transfer/past-EMI cases** (DATA-6)                 |
| Recurring due dates                                                | `recurrence.ts`                                               | `recurrence.spec.ts`                                 | Correct (stepped from the start date)                                 |
| Budgets                                                            | `budget-progress.ts`                                          | `budget-progress.spec.ts`                            | Correct                                                               |
| Maintenance due (time or distance)                                 | `apps/api/src/modules/maintenance/schedule-engine.ts:120-139` | `schedule-engine.spec.ts`                            | Correct; wrong after restore (DATA-5) or a lowered odometer (DATA-11) |
| Fleet analytics                                                    | `analytics/fleet.ts`                                          | `fleet.spec.ts`                                      | Correct                                                               |

---

## 7. Performance findings

**PERF-1 · HIGH · P1 · Verified: the notification bell rebuilds the inbox every minute for each visible tab**

- **Where:**
  - `apps/web/src/features/notifications/hooks/use-notifications.ts:43-49` (`refetchInterval: 60_000`)
  - `apps/api/src/modules/notifications/notifications.service.ts:43` (`SYNC_EVERY_MS = 60 s`), `:115-124`, sources `:270-383`
- **Problem:** Each poll runs a full sync over 8 sources. That includes `fuel.summary` per vehicle, which loads every fill-up, plus `createMany`/`deleteMany`: about 20+ queries per tab per minute, growing with each vehicle.
- **Impact:** This is the largest steady database load. It will saturate the pool and Neon compute first.
- **Fix:** Poll every 5 minutes and read the stored rows. Re-sync on writes (`forget()` already exists) and in dispatch.
- **Complexity:** S (intervals) / M (event-driven).

**PERF-2 · MEDIUM · P2 · Reviewer: whole-history loads on hot paths**

- **Where:** Fuel list, summary and get (`fuel.service.ts:53-100,194-205`, a documented shortcut), maintenance schedules (`maintenance.service.ts:132-160`), diagnostics timeline (`diagnostic-scans.service.ts:243-262`), recurring and loans (`Paginated.of`).
- **Impact:** Cost grows with each heavy user's history on every dashboard view and sync.
- **Fix:** Store per-fill mileage at write time or cache it per vehicle by `updatedAt`, then page in SQL.
- **Complexity:** M.

**PERF-3 · MEDIUM · P1 · Reviewer: CPU- and memory-heavy work on a small instance**

- **Where:** argon2id at library defaults (64 MiB, t=3, p=4; `apps/api/src/modules/auth/password.service.ts:4-8`); sharp up to 60 MP (`apps/api/src/storage/thumbnail.service.ts:28`); a 10 MB restore parsed on the event loop.
- **Impact:** Four concurrent logins use about 256 MiB and fill the 4-thread libuv pool that DNS and file I/O share. On a 512 MB free instance that risks running out of memory.
- **Fix:** argon2 at 19 MiB, t=2, p=1 (the OWASP minimum) or a hashing semaphore; `sharp.concurrency(1)` and about a 25 MP cap.
- **Complexity:** S.

**PERF-4 · LOW · P2 · Reviewer: the digest re-syncs users who have nothing to send on every run until midnight**

- **Where:** `email-digest.service.ts:171` (returns before the claim at `:174`).
- **Fix:** Record a "nothing today" claim.
- **Complexity:** S.

**PERF-5 · LOW · P2 · Reviewer: vehicle photo links change on every response, so images are downloaded again**

- **Where:** `vehicles.service.ts:119-123`.
- **Fix:** Sign within a fixed hourly time bucket.
- **Complexity:** S.

**PERF-6 · INFO · Verified (build): frontend bundle**

- **Entry chunk:** 863 KB raw / **268 KB gzip**. It holds react-dom, zod, react-router, axios, TanStack Query, date-fns and sonner.
- **Routes:** All lazy, 258 JS files in total (3.4 MB).
- **Largest lazy chunks:**
  - OBD code library: 533 KB / 75 KB gzip
  - Recharts: 391 KB / 111 KB gzip
  - trip map: 154 KB / 45 KB gzip
- **OCR:** onnxruntime and the 15 MB OCR models load only in a worker on the first scan and are then cached.
- **Assessment:** Acceptable for launch. Zod in the entry chunk is the main trim candidate later.

**Scale assessment** (reasoned from code; there is no load test, so no user count is claimed)

| Users                                           | Expected bottleneck                                                                                                                                                                                                                                | Action                                                                                                                              |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 100                                             | Free-plan sleep: 70–101 s first request, idle sign-outs (REL-1); pushes 2–4×/day (REL-4); the Resend quota if digests are on                                                                                                                       | Keep the API awake or move to a paid instance, fix the refresh, use a reliable scheduler, check the Resend plan                     |
| 1,000                                           | Bell syncs and dashboard bursts against a 10-connection pool on one small instance (PERF-1, REL-2); argon2 memory spikes (PERF-3); a dispatch run longer than 180 s (REL-4); public Nominatim/OSRM blocks (REL-11)                                 | Cut the sync rate, size the pool with timeouts, paid Render and Neon compute, self-hosted or other free-tier providers with caching |
| 10,000                                          | One instance can't keep up, and a second is blocked by in-memory state: throttler counters (`app.module.ts:51`), the dispatch flag (`push.service.ts:64`), sync maps. Sequential dispatch takes hours. Per-IP limits hit users behind carrier NAT. | Redis-backed throttler storage, a database lease for dispatch, a queue and workers (BullMQ is planned), 2+ instances                |
| 100,000                                         | Full-table passes per run (`pushSubscription.findMany`, the `userPreference` scan); `email_digest` grows by one row per user per day; log volume                                                                                                   | Sharded jobs, retention and archiving, a proper observability stack                                                                 |
| Heavy single user (thousands of fills/expenses) | Full fuel history on every call; analytics fan-out over up to 100 vehicles; restore, import and report past the 15 s timeout; reports fetch 100 rows per sequential request                                                                        | Store mileage at write time, bound the fan-out, longer timeouts or background jobs                                                  |

---

## 8. Deployment findings

### 8.1 What is configured and verified

| Item                          | State                                                                                                                                                                                                                                                              | Evidence                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| CI on main and production     | Configured, **passing on `72d6920`**. `checks`: install, codegen, format, lint, types, API unit, migrate, API end-to-end, web tests, build. `browser`: migrate, seed, build, servers, Playwright. `docker`: build and start the stack behind Caddy, serve the web. | `.github/workflows/ci.yml`, run 48248623023                             |
| Security workflow             | Gitleaks over the full history, CodeQL, dependency review; **passing**                                                                                                                                                                                             | `.github/workflows/security.yml`, run 48248622886                       |
| Hosted API                    | Render free plan, Singapore, `autoDeploy: true`, health check `/api/v1/health`; start = `prisma migrate deploy && prisma db seed && exec node dist/main.js`                                                                                                        | `render.yaml` on `production`                                           |
| The hosted API actually works | **Verified indirectly.** 26 of 26 "Push reminders" runs succeeded. The two most recent scheduled runs took 71 s and 101 s against the live API with `--fail-with-body`, which means the secrets are set and the API returned 2xx after waking.                     | GitHub runs 48216288217, 47993038379                                    |
| Web hosting                   | Cloudflare Pages with `_headers` and `_redirects`; optional Pages Function proxy                                                                                                                                                                                   | `apps/web/public/_headers`, `functions/api/[[path]].ts` on `production` |
| Self-hosting                  | `docker-compose.prod.yml` + Caddy + `deploy/backup.sh`; started in CI                                                                                                                                                                                              | `docs/deployment/self-hosting.md`                                       |
| Branch model                  | `main` (generic) → `production` (main + hosting files) by merge commit; production is caught up through PR #54                                                                                                                                                     | `CLAUDE.md` "Branches"                                                  |
| Configuration safety          | Zod-validated env. Production refuses a `*` CORS origin and defaults Swagger off. Secrets are entered in the Render dashboard, not in `render.yaml`.                                                                                                               | `apps/api/src/config/env.validation.ts:134-139,197`                     |

### 8.2 Findings

**DEP-1 · HIGH · P0 · Verified: the free instance sleeps, and nothing keeps it awake**

- **Evidence:** The live dispatch runs on 08/12 and 09/12 took 71–101 s, which is a cold start. The keep-awake GitHub Action was removed in PR #46 in favour of an external uptime monitor that the docs recommend. Its absence, or failure, at those times is consistent with this evidence; NOT VERIFIED which.
- **Impact:** First requests take more than a minute. Combined with REL-1 this signs users out.
- **Fix:** Set up the external monitor (cron-job.org or UptimeRobot, free) on `/api/v1/health/live` every 10 minutes, or move to a paid instance.
- **Complexity:** S (maintainer configuration).

**DEP-2 · MEDIUM · P1 · Verified (config) / Reviewer: migrations and seed run on every start, over the pooled URL, with the advisory lock off**

- **Where:** `render.yaml` start command and `PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK` (on `production`); `docs/architecture/database.md:86` says "pre-deploy", which contradicts this; `apps/api/prisma.config.ts` (seed runs through `tsx`).
- **Impact:**
  - Every wake pays for the Prisma CLI and tsx.
  - A failed migration is a full outage.
  - Two overlapping starts can apply the same migration twice, after which Prisma marks it failed (P3009) and blocks deploys until it is resolved by hand.
- **Fix:** Run `migrate deploy` once per release with Neon's direct (unpooled) URL and the lock on (a CI job on `production`, or Render's pre-deploy on a paid plan), and start with `node dist/main.js` only.
- **Complexity:** S.

**DEP-3 · MEDIUM · P1 · NOT VERIFIED: deploys are not gated, and there is no staging**

- **Problem:**
  - `autoDeploy: true` deploys every push to `production`. Whether Render waits for CI ("after CI checks pass") is a dashboard setting that can't be seen from the repo.
  - There is no staging environment, so the first real run of a migration is on production data.
- **Fix:**
  - Set Render to deploy after checks pass.
  - Protect `production` with a ruleset: pull request required, merge commit only, CI required.
  - Add a free Neon branch plus a second Render service as staging.
- **Complexity:** S–M.

**DEP-4 · MEDIUM · P1 · Reviewer: no documented rollback**

- **Problem:** Render can roll back the code, but migrations are forward-only, so rolling back across a schema change can break the API.
- **Fix:** Document expand/contract migrations and a rollback runbook (Render rollback, Neon point-in-time branch).
- **Complexity:** S.

**DEP-5 · MEDIUM · P1 · NOT VERIFIED: backups and recovery**

- **Neon:** The point-in-time window depends on the plan (short on free) and has not been checked.
- **R2:** Files have no versioning or backup.
- **Recovery:** No restore drill is recorded.
- **Self-hosting:** `deploy/backup.sh` keeps plaintext dumps on the same host (SEC-17).
- **Fix:** Confirm the Neon retention, take a weekly logical dump off-platform, enable R2 object versioning or copies, and run one restore drill.
- **Complexity:** S–M.

**DEP-6 · MEDIUM · P0 (verification) · NOT VERIFIED: what the rate limiter keys on in production**

- **Problem:** `TRUST_PROXY` defaults to 0. On Render without the Pages proxy, `req.ip` would then be Render's proxy, so every user shares one bucket and login would be capped at 10 a minute for everyone. With the Pages proxy, the key is `x-client-ip`, but only if `PROXY_SECRET` is set and the Function overwrites any client-sent copy.
- **Fix:** Check the Render env (`TRUST_PROXY`, `PROXY_SECRET`) and the Function code. Then make two quick logins from different networks and confirm they get separate 429 counters.
- **Complexity:** S.

**DEP-7 · LOW · P2 · Verified: the reminder schedule depends on GitHub's best-effort cron**

- **Evidence:** In the last four days scheduled runs fired 2–4 times a day instead of 24.
- **Fix:** A free external scheduler (cron-job.org or a Cloudflare Workers Cron Trigger) calling the same endpoint hourly. See REL-4.
- **Complexity:** S.

**DEP-8 · INFO · Verified: `production` docs differ from `main` by design**

- **Evidence:** `git diff main production` shows 17 files: the three hosting items plus 14 docs and comments that keep the hosted wording.
- **Note:** Expected from the `-s ours` merge. New doc changes on `main` reach `production` by merge.

**Environment separation:**

- Development and production are separated by `NODE_ENV` and Zod-validated env, with production-only refusals (CORS `*`, Swagger) and the demo-account seed behind its own command.
- There is no staging environment (DEP-3).
- Production could still run with no email provider (REL-10) or with the public demo map services (REL-11). Both are configuration that should be refused or warned about at boot.

---

## 9. Missing production essentials

1. **Legal and privacy pack.** The following don't exist, though sign-up asks users to accept the first two:
   - Terms of Service and Privacy Policy, on public routes, with the accepted version stored;
   - a support/grievance contact;
   - a processors list (Resend, R2, Neon, Render, Cloudflare, OSM/Nominatim/OSRM, push services, HIBP);
   - consent for location;
   - a cookie and storage note.
2. **Safe sign-up:** the SEC-1 fix and an email-sending budget (SEC-2).
3. **Error tracking and alerting:**
   - Sentry's free tier on the API and web, tagged with `x-request-id`;
   - an uptime monitor on `/health` that alerts;
   - the request id shown in error states.
4. **An always-reachable API:** keep-awake or a paid instance, and a refresh that only signs out on a 401 (REL-1, DEP-1).
5. **Migrations out of the start command** (DEP-2), **database pool timeouts** (REL-2) and **a lighter bell** (PERF-1).
6. **A reliable hourly scheduler** with failure visibility (REL-4).
7. **Verified backups** and one restore drill (DEP-5).
8. **Production configuration checks:** `TRUST_PROXY`/`PROXY_SECRET`, `EMAIL_PROVIDER`, explicit `GEOCODER_URL`/`ROUTER_URL`/`VITE_MAP_TILE_URL`, a private R2 bucket and its CORS.
9. **Data-loss fixes:** document renewal (DATA-1) and partial updates (DATA-2).
10. **PWA icons** (PNG 192/512, maskable, apple-touch-icon) for installs and push badges (UX-11).

---

## 10. Recommended prioritized roadmap

### P0: must fix before production

| #    | Task                                                  | Why it matters                                                                                     | Proposed solution                                                                                                                                                                                                                                                              | Size      | Depends on        | Files likely affected                                                                                                                                                                                                                                |
| ---- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0-1 | **SEC-1** Bind email verification to the registration | Account takeover of new users                                                                      | Verify requires the password (or a rotating nonce); revoke codes in `replaceUnverified`; end-to-end test of the attack                                                                                                                                                         | S         | none              | `apps/api/src/modules/auth/auth.service.ts`, `users/users.service.ts`, `packages/shared/src/auth/auth.schema.ts`, `apps/web/src/features/auth/verify-email-route.tsx`, `apps/api/test/auth.e2e-spec.ts`                                              |
| P0-2 | **DATA-1** Renewal creates a new document             | Permanent loss of certificates                                                                     | "Renew" posts a create copying type, vehicle and issuer; the old one stays (expired); test the save                                                                                                                                                                            | M         | none              | `apps/web/src/features/documents/document-form-route.tsx`, `documents.service.ts`, `documents.test.tsx`                                                                                                                                              |
| P0-3 | **UX-1 + UX-3 + SEC-16/UX-2** Legal and privacy pack  | Consent to documents that don't exist; location collected without notice; no grievance contact     | Write the ToS and Privacy Policy (with legal review); public `/terms`, `/privacy` and `/support` routes with configurable URLs; links on register, the auth footer, Settings and the error fallback; store `termsVersion`; make fuel location opt-in with a one-line explainer | M + legal | Legal text        | `apps/web/src/app/router/routes.tsx`, `features/auth/register-route.tsx`, `features/fuel/components/location-field.tsx`, `components/layout/user-menu.tsx`, `apps/api/prisma/schema.prisma` (+ migration), `packages/shared/src/auth/auth.schema.ts` |
| P0-4 | **REL-1 + DEP-1** Stop idle sign-outs                 | Users logged out at random on the hosted plan                                                      | Web: sign out only on a 401; on a timeout or network error show "Waking the server… Retry" and retry with about a 60 s timeout. API: a 60 s grace window for `previousTokenHash` (re-issue, don't revoke). Maintainer: external keep-awake monitor or a paid instance          | M         | DEP-2 helps       | `apps/web/src/lib/api-client.ts`, `apps/web/src/app/router/guards.tsx`, `apps/api/src/modules/auth/auth.service.ts`, `apps/api/test/auth.e2e-spec.ts`                                                                                                |
| P0-5 | **SEC-6** Redact `x-proxy-secret` and rotate it       | The rate-limit bypass key is in the logs                                                           | Add the header to `REDACT_PATHS`; rotate in Render and Pages                                                                                                                                                                                                                   | S         | none              | `apps/api/src/config/logger.config.ts`                                                                                                                                                                                                               |
| P0-6 | **DEP-6 + REL-10** Verify production configuration    | A wrong `TRUST_PROXY` makes everyone share one login limit; no email provider blocks every sign-up | Check the Render env; two-network login test; refuse to boot in production without `EMAIL_PROVIDER` (or require an explicit opt-out)                                                                                                                                           | S         | Maintainer access | `apps/api/src/config/env.validation.ts`                                                                                                                                                                                                              |

### P1: must fix before public launch

| #     | Task                                                   | Why it matters                                                                 | Proposed solution                                                                                                                                                                       | Size | Files likely affected                                                                                                                  |
| ----- | ------------------------------------------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------- |
| P1-1  | **OPS-1** Error tracking, uptime alerting, request ids | Outages go unseen                                                              | Sentry free tier on the API and web; uptime alert on `/health`; show the request id in `ErrorState` and toasts; `userId` in pino `customProps`                                          | S–M  | `apps/api/src/main.ts`, `config/logger.config.ts`, `apps/web/src/main.tsx`, `components/feedback/*`                                    |
| P1-2  | **REL-2** Pool size and timeouts; bounded fan-out      | Hangs and pool exhaustion                                                      | `PrismaPg({ max, connectionTimeoutMillis: 5000, idleTimeoutMillis, options: "-c statement_timeout=10000" })`; limit analytics and dashboard concurrency                                 | S–M  | `apps/api/src/database/prisma.service.ts`, `analytics.service.ts`, `dashboard.service.ts`                                              |
| P1-3  | **PERF-1** Lighter bell                                | Steady database load                                                           | 5-minute poll; summary reads stored rows; sync on writes and in dispatch                                                                                                                | S–M  | `use-notifications.ts`, `notifications.service.ts`                                                                                     |
| P1-4  | **DEP-2** Migrations out of the start command          | Outage and duplicate-migration risk; slow wakes                                | A CI job on `production` with the direct URL and the lock on; start `node dist/main.js`                                                                                                 | S    | `render.yaml` (production), `.github/workflows/*`, `docs/architecture/database.md`                                                     |
| P1-5  | **REL-4 + DEP-7** Reliable dispatch                    | Late reminders; failed runs look green; duplicate pushes                       | Free external hourly scheduler; return a failure status or counts when users fail; claim `pushedAt` before sending; align the curl and job timeouts                                     | M    | `.github/workflows/notify.yml`, `push.service.ts`, `dispatch.controller.ts`                                                            |
| P1-6  | **DATA-2** Update schemas without defaults             | Latent file deletion and loan corruption                                       | Separate base schemas; test `parse({}) → {}`                                                                                                                                            | S    | `packages/shared/src/documents/document.schema.ts`, `expenses/recurring.schema.ts`, `expenses/budget.schema.ts`                        |
| P1-7  | **DATA-3** Fuel uses the full odometer history         | Inconsistent odometer; blocked transfers                                       | `OdometerHistoryService.around` in `FuelService`                                                                                                                                        | S    | `fuel.service.ts`, `test/fuel.e2e-spec.ts`                                                                                             |
| P1-8  | **DATA-4** Client ids everywhere                       | Duplicate fill-ups and money                                                   | `crypto.randomUUID()` per form; idempotent create for fuel, recurring, loans, documents and reminders                                                                                   | S    | `fuel-form-model.ts`, `fuel.service.ts`, shared schemas, the matching services                                                         |
| P1-9  | **DATA-5, DATA-6, DATA-8** Restore/transfer fidelity   | Wrong maintenance status and loan totals; lost reminders and refunds           | Export completions and refunds; reminders section; fix the loan double count; honest UI text                                                                                            | M    | `backup.service.ts`, `backup.schema.ts`, `vehicle-loans.service.ts`, `backup/route.tsx`, `docs/architecture/backup.md`                 |
| P1-10 | **SEC-2, SEC-8, SEC-9** Auth hardening                 | Mail bombing; quota exhaustion; password guessing; stale reset links           | Per-address cooldown and global email budget; Turnstile; credential throttle on step-up routes; revoke reset codes on password or email change                                          | S–M  | `auth.service.ts`, `email.service.ts`, `settings.controller.ts`, `settings.service.ts`                                                 |
| P1-11 | **SEC-3, SEC-4, SEC-5** Resource exhaustion            | One user can stall or crash the API, or fill storage                           | `stream.pipeline` for local downloads; dry-run previews and one import at a time; pending-slot quota                                                                                    | S–M  | `local-storage.controller.ts`, `trip-import.service.ts`, `expense-import.service.ts`, `documents.service.ts`, `attachments.service.ts` |
| P1-12 | **REL-11** Map providers                               | The public demo servers' policies forbid production use and they will throttle | Require `GEOCODER_URL`/`ROUTER_URL` in production, or warn loudly at boot; self-host or pick free-tier providers; cache reverse lookups rounded to about 100 m; set `VITE_MAP_TILE_URL` | S    | `env.validation.ts`, `geocoding.service.ts`, Pages env                                                                                 |
| P1-13 | **REL-3** Per-call timeouts for long operations        | Restore files lost when the client gives up                                    | About 120 s timeout for restore, import and export                                                                                                                                      | S    | `apps/web/src/features/backup/*`, the import hooks                                                                                     |
| P1-14 | **REL-6** Email resilience                             | Transactional mail blocked by digest volume                                    | Retry 429 and 5xx once; separate or capped digest sends; alert on `FAILED` digests                                                                                                      | S    | `resend-email.provider.ts`, `email-digest.service.ts`                                                                                  |
| P1-15 | **PERF-3** argon2 and sharp limits                     | Memory exhaustion on a small instance                                          | argon2 19 MiB, t=2, p=1 (or a semaphore); `sharp.concurrency(1)`, about a 25 MP cap                                                                                                     | S    | `password.service.ts`, `thumbnail.service.ts`                                                                                          |
| P1-16 | **DEP-3, DEP-4, DEP-5** Deploy gate, rollback, backups | Unsafe releases; unknown recovery                                              | Deploy after checks; rulesets on `main` and `production`; staging on a Neon branch; rollback runbook; backup checks and a drill                                                         | S–M  | Render and GitHub settings, `docs/deployment/*`                                                                                        |
| P1-17 | **REL-5** Real error states on detail pages            | Offline looks like deleted records                                             | Branch on `isError` → `ErrorState` with retry; "not found" only for 404                                                                                                                 | S    | About 12 routes in `features/maintenance`, `features/trips`                                                                            |
| P1-18 | **UX-6, UX-7** Accessibility and small-phone dialogs   | Screen-reader users miss errors; Save off-screen                               | `aria-describedby` in `FormField`; `max-h-[90dvh] overflow-y-auto` in `DialogContent`                                                                                                   | S    | `components/common/form-field.tsx`, `components/ui/dialog.tsx`                                                                         |
| P1-19 | **UX-15** Vehicles without a final plate               | New and temporary-number cars, and non-Indian users, can't be added            | "Not registered yet / temporary" option; region-aware plate rule                                                                                                                        | M    | `packages/shared/src/vehicles/vehicle.schema.ts`, the vehicle form                                                                     |
| P1-20 | **SEC-14** Storage sweep on a timer                    | Deleted accounts' files linger (DPDP erasure)                                  | Hourly sweep or `sweep.soon()` after deletes                                                                                                                                            | S    | `storage-sweep.service.ts`                                                                                                             |

### P2: recommended soon after launch

- **Sign-up and API hardening:** SEC-7 (atomic code attempts), SEC-10 (enumeration), SEC-11 (CSP + HSTS), SEC-12 (offer caps), SEC-13 (search page cap), SEC-15 (health throttle), SEC-17 (`backup.sh`), SEC-18 (dependency updates).
- **Data correctness:** DATA-7 (atomic transfer), DATA-9, DATA-10, DATA-11, DATA-12, DATA-13.
- **Performance:** PERF-2 (store mileage at write time, page in SQL), PERF-4, PERF-5.
- **Reliability:**
  - REL-7: disconnect Prisma after the HTTP server closes.
  - REL-8: R2 retries 2 with a 10 s timeout.
  - REL-9: auto-reload on `vite:preloadError`; an offline app shell.
- **Security-event logging (OPS-2):** structured events for failed logins, password and email changes, and account deletion, with alert thresholds.
- **UX:**
  - UX-8: first-run value bullets; an "archived vehicles" empty state.
  - UX-9: contrast fixes.
  - UX-10: skip link and landmarks.
  - UX-11: PWA icons.
  - UX-12: date picker on the fill-up form.
  - UX-13: the back arrow keeps filters.
  - UX-14: deletion feedback with record counts.
- **Quick-add and links:**
  - Quick-add links survive register and verify.
  - "Log maintenance" opens a service record.
  - Fuel receipts can be reached from the fill-up.
- **Test reliability:** the fuel history paging test failed once under CPU contention (it passed 3/3 alone). Raise its `findBy` timeout or run the suites one after another.

### P3: future improvements

- Fuel Station Intelligence: merge `feat/fuel-station-map` and the later phases.
- Fuel analytics: monthly series, price trend, city vs highway.
- A full vehicle-history timeline.
- Analytics comparison and fleet PDF/CSV.
- Search over schedules, parts, inspections, plans and scans.
- Horizontal scaling: Redis throttler storage, a database lease for dispatch, a BullMQ queue and workers.
- Optimistic concurrency for offline sync (DATA-17).
- FK indexes and expand/contract migrations as tables grow (DATA-14).
- iOS and Wi-Fi OBD adapters.
- Bundle trimming (Zod in the entry chunk).

---

## 11. Production launch checklist

**Code (P0)**

- [ ] SEC-1 fixed, with an end-to-end test of the re-registration attack
- [ ] DATA-1 renewal keeps the old document, with a test of the renewal save
- [ ] Terms, Privacy and Support pages live; linked from register, the footer, Settings and the error screen; accepted version stored
- [ ] Fuel location is opt-in, with an explainer
- [ ] Refresh signs out only on a 401; cold-start "waking" state; refresh grace window
- [ ] `x-proxy-secret` redacted; the secret rotated in Render and Pages
- [ ] API refuses to boot in production without an email provider

**Configuration (maintainer)**

- [ ] External keep-awake monitor on `/api/v1/health/live` every 10 minutes (or a paid instance), and an alerting uptime check on `/api/v1/health`
- [ ] Hourly dispatch from a reliable scheduler (cron-job.org or Cloudflare Cron), with `DISPATCH_SECRET`
- [ ] Render env checked: `NODE_ENV=production`, `TRUST_PROXY`/`PROXY_SECRET` as intended, `EMAIL_PROVIDER=resend` with a verified sending domain, `CORS` origins = the Pages domain only, `SWAGGER_ENABLED` unset
- [ ] `GEOCODER_URL`, `ROUTER_URL` and `VITE_MAP_TILE_URL` set to providers whose usage policy allows the expected traffic
- [ ] R2 bucket private; CORS allows only the Pages origin; signed-length enforcement checked
- [ ] Rate limiting tested from two networks (separate counters)
- [ ] Render deploys only after CI passes; rulesets on `main` and `production` (no deletion, no force push, pull request required, merge commit only into `production`)
- [ ] Neon backup window confirmed; one point-in-time restore drill to a branch; R2 versioning or copy
- [ ] Resend plan quota is enough for digest volume plus transactional mail

**Release**

- [ ] `main` → `production` pull request with a merge commit; CI and Security green
- [ ] Migrations reviewed for locking; run once with the direct URL before the deploy (after P1-4)
- [ ] Smoke test on production, both phone and desktop:
  - [ ] register → verify → add vehicle → fill-up → expense → document upload → reminder → push → logout
  - [ ] password reset email arrives
  - [ ] calendar feed opens
- [ ] Sentry receiving events from both apps; the request id is visible in a forced error
- [ ] CHANGELOG entry and release notes; README states which features are in this release (not Fuel Station Intelligence)
- [ ] Rollback plan written down: Render rollback, plus a Neon branch from before the deploy

---

## 12. Final recommendation

1. **Would I deploy this to production today?** No. The code is far more complete and better tested than most projects at this stage. But SEC-1 (account takeover) and DATA-1 (document loss) are real defects in core flows, and the hosted setup signs people out after it has been idle.
2. **Would I allow real users to register?** Not publicly yet. After the P0 list, yes, for an invite-only beta of people who know it is a beta.
3. **Would I trust it with users' financial and vehicle records?** Its money handling is careful: Decimal everywhere, CHECK constraints, linked expenses without double entries, and loan principal kept out of cost. I'd trust that core after P0. I would not yet rely on backup/restore and vehicle transfer as the only copy (DATA-5, DATA-6, DATA-8), or on recovery without a verified Neon backup and a restore drill.
4. **The five biggest blockers:**
   - SEC-1, the account takeover at sign-up
   - DATA-1, renewal deleting documents
   - the missing Terms, Privacy Policy and support contact, plus location captured without consent
   - REL-1 with DEP-1, idle sign-outs on a sleeping instance
   - OPS-1, no error tracking or alerting, so problems go unseen
5. **What to fix first:**
   - Start with SEC-1 and SEC-6, both small.
   - Then DATA-1 and the REL-1 web/API changes, together with turning on the keep-awake monitor and the production configuration checks.
   - Then the legal and privacy pack, starting the legal drafting now because it takes the longest.
6. **What can safely wait until after launch:** Everything in P2/P3:
   - CSP, enumeration and the other LOW security items
   - performance work beyond the bell and the pool
   - atomic transfer
   - the smaller UX and accessibility polish
   - fuel station intelligence and the analytics extras
   - horizontal scaling
7. **Evidence still needed before calling it production-ready:**
   - a production smoke test of the full first-run flow on a phone;
   - screenshots or a manual pass of the main screens at 360 px and with a screen reader;
   - the production configuration checks above, including the two-network rate-limit test;
   - a successful backup restore drill;
   - a short load test (for example k6 at about 50 concurrent users on dashboard, bell and fuel) showing pool and latency headroom;
   - a week of Sentry and uptime data without unexplained errors;
   - legal sign-off on the Terms and Privacy Policy;
   - a real ELM327 adapter tested over Bluetooth and USB.

---

## Appendix A. Commands run for this audit

All were read-only with respect to the project. Checks ran in a scratch worktree of `main` that reused the existing installed packages; nothing was installed.

| Command                                                                                           | Result                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `git worktree add --detach <scratch> origin/main`                                                 | Clean `main` at `72d6920` for the audit (outside the repo)                                                                                                                                                                               |
| `tsc -p packages/shared` (build) and `prisma generate` (scratch worktree only)                    | OK; Prisma Client 7.10.1 generated                                                                                                                                                                                                       |
| `prettier --check .`                                                                              | Pass: "All matched files use Prettier code style!"                                                                                                                                                                                       |
| `tsc --noEmit` (shared, api) and `tsc -b` (web)                                                   | Pass, 0 errors                                                                                                                                                                                                                           |
| `eslint .` (api, web)                                                                             | Pass, 0 problems                                                                                                                                                                                                                         |
| `vitest run --dir src` (api unit)                                                                 | **57 files, 326 tests passed** (19.5 s)                                                                                                                                                                                                  |
| `vitest run` (web)                                                                                | 41 files: **380 passed, 1 failed** when run alongside the API suite. The failure was `fuel.test.tsx` "fuel history paging", which then passed 3/3 alone, so it is load-sensitive, not a regression. CI's web step passed on this commit. |
| `vite build` (web) and a sourcemap build                                                          | Pass; entry 268 KB gzip, 258 chunks, warning for chunks over 700 kB                                                                                                                                                                      |
| Credential-pattern scan of the built bundle (locations only)                                      | 0 hits; only `VITE_API_BASE_URL` and `VITE_MAP_TILE_URL` used                                                                                                                                                                            |
| `pnpm audit`                                                                                      | 1 high (`effect`, through prisma), 1 low (`minimatch`, through shadcn); 1,162 dependencies                                                                                                                                               |
| Design-skill grep checks (`.claude/skills/automate-design/references/design-review-checklist.md`) | 0 raw colours; other hits deliberate (OTP and plate inputs, `Intl` display names, the fixed-width report)                                                                                                                                |
| GitHub API: CI run 48248623023, Security run 48248622886 on `72d6920`                             | All jobs and steps succeeded (`checks`, `browser`, `docker`; Gitleaks, CodeQL, dependency review)                                                                                                                                        |
| GitHub API: "Push reminders" workflow runs                                                        | 26/26 success; dispatch steps of 71 s and 101 s (live API wake); 2–4 scheduled runs a day                                                                                                                                                |
| Not run locally                                                                                   | API end-to-end and Playwright, which need PostgreSQL and the browser stack. CI ran both on this exact commit and they passed. No load test, no production requests.                                                                      |

## Appendix B. Not verified

- **Production configuration:** Render env values (`TRUST_PROXY`, `PROXY_SECRET`, `EMAIL_PROVIDER`, `GEOCODER_URL`, `ROUTER_URL`), the deploy-after-CI setting, instance size, and log access and retention.
- **Providers:** Neon plan, point-in-time window and connection limits; R2 bucket privacy, CORS and signed-length enforcement; Resend plan quota and domain status.
- **Behaviour not observed:**
  - whether Render forwards a request after the browser gives up (the REL-1 revocation path);
  - Cloudflare Pages' handling of old asset files across deploys;
  - whether responses are compressed.
- **Not rendered or exercised:**
  - rendered UI at 360/390/768/1280/1440 px in both themes;
  - Stitch parity;
  - screen-reader and keyboard passes;
  - the PWA install with an SVG-only manifest;
  - `datetime-local` display on devices;
  - real ELM327 hardware over BLE and USB;
  - Web Push on iOS and Android in practice;
  - OCR accuracy on real photos and model load time on low-end phones.
- **Not run:** load or concurrency behaviour beyond reading the locks; `prisma migrate diff` drift check.
- **Unmerged work:** the contents of `feat/fuel-station-map` (out of scope: not on `main`).
