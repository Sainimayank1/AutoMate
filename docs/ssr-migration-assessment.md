# AutoMate: SSR migration assessment (Phase 0)

|                |                                                                                                                                                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Date           | 10/12/2026                                                                                                                                                                                                                                                                           |
| Code inspected | `main` at `2b9b543` (Merge pull request #55), clean working tree                                                                                                                                                                                                                     |
| Hosted setup   | `production` at `d3bffc7` (`render.yaml`, `functions/api/[[path]].ts`, `docs/architecture/deployment.md`), read with `git show`, no checkout                                                                                                                                         |
| Method         | Read the code and docs; read the official React Router, React, TanStack Query, Vite, Cloudflare and Render docs (Appendix C); one production build and one local throttled measurement (Appendix A); two throwaway SSR spikes outside tracked files, deleted afterwards (Appendix B) |
| Changes made   | None to code, configuration, dependencies, schemas, workflows or deployment. This file is the only output.                                                                                                                                                                           |
| Status         | **Awaiting review.** Nothing in §12 starts before the architecture in §9 is approved.                                                                                                                                                                                                |

Paths are relative to the repository root; `features/…` means `apps/web/src/features/…`. "Verified" means it was run or read in code during this audit, not inferred.

---

## Summary

**What the audit found**

1. **83 pages. 77 show only the signed-in user's own data. 6 are public, and all 6 are auth pages.** There is no landing page, no public content, no public API data and no public docs served by the web app. `/` redirects to `/dashboard`. The pages where search indexing makes any sense are `/login`, `/register` and `/forgot-password`. The planned `/terms`, `/privacy` and `/support` pages (production-readiness audit P0-3) will join them when they are built.
2. **Every URL returns the same empty shell today.** Verified: the HTML a crawler or link-preview bot receives has 8 visible characters ("AutoMate"). On a throttled phone profile, `/login` paints first at about 2.2 s and its largest element at about 3.0 s (§2.9).
3. **The auth design, not React, blocks server rendering of signed-in pages.** The access token lives only in memory. The refresh cookie is scoped to `Path=/api/v1/auth`, rotated on every use, and a reused token ends the session. A page server at `/dashboard` never receives any credential. Giving it one would mean redesigning a security control (§5).
4. **The hosting can't run runtime SSR within the free tiers.** Cloudflare Workers and Pages Functions on the free plan allow 10 ms of CPU per request, and Cloudflare's own docs say SSR typically needs 10–20 ms. Our guest pages took 13–61 ms each to render in Node during the spike. Render's free plan can't keep a second service awake, and a sleeping one takes about a minute to start: the production-readiness audit measured 70–101 s for the API. Signed-in SSR would also have to call that API on every page load (§7).
5. **The code itself is close to SSR-capable.** Verified by a spike: a Vite SSR build of the real route tree imports and renders in Node with no errors. The guest pages render their full content once `SessionGate` stops holding them behind the session check. Leaflet crashes on import in Node, but only lazy imports reach it.
6. **Today's measured slowness comes from client start-up, not from the lack of SSR.**
   - Every page, `/login` included, waits behind a full-screen loader for `POST /auth/refresh`, a cross-site call to a free API that may be asleep.
   - The startup chunk is 268 KB gzipped, above the 200 KB budget in `frontend.md` §12. It includes the whole of `zod`.
   - Opening a signed-in deep link while signed out downloads that page's code before redirecting: 542 KB of JS and an LCP of 5.2 s for `/dashboard`.

**Recommendation: Option 4, the hybrid (§8, §9).**

- **Public pages:** prerendered at build time into static HTML and served by the hosts you use today.
- **Signed-in pages (77):** stay client-rendered and marked `noindex`.
- **Unchanged:** no runtime server, no auth change, no hosting change, no new dependency.
- **How:** React Router's data-mode static APIs, applied to the existing route tree and module registry. The spike confirmed they resolve our `lazy` routes. React Router framework mode is the fallback.

**This is not a full SSR migration, and it should not be described as one.** 77 of 83 pages stay client-rendered on purpose, for the reasons in §10. If you want runtime SSR for the signed-in app anyway, §9.3 lists what has to happen first: an auth redesign, a paid or different runtime host, and an API that is always awake. That is a different project, several times the size.

**Decisions needed from you are in §18.**

---

## 1. Current architecture overview

| Piece                 | Installed version and setup                                                                                                               |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime and tooling   | Node 24.20.0 (`engines: >=24`), pnpm 12.15.0, Turborepo-style pnpm workspace (`apps/*`, `packages/*`)                                     |
| TypeScript            | 6.0.3, `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride` (`tsconfig.base.json`)                                                  |
| React / React DOM     | 19.3.1                                                                                                                                    |
| Bundler               | Vite 8.4.1 with `@vitejs/plugin-react` 6 and `@tailwindcss/vite` 4.3; `worker.format: "es"`; `onnxruntime-web` excluded from pre-bundling |
| Router                | React Router 8.5.3, **data mode**: `createBrowserRouter(routes)` + `RouterProvider` from `react-router/dom`. No `@react-router/dev`.      |
| Server state          | TanStack Query 5.108.4, one module-level `QueryClient` (`apps/web/src/lib/query-client.ts:43`)                                            |
| Client state          | Zustand 5.1.0: session (memory), regional preferences and active vehicle (both persisted to `localStorage`)                               |
| Forms                 | React Hook Form 7.92 + Zod 4.6 (schemas from `packages/shared`)                                                                           |
| HTTP                  | Axios 1.21 through `apps/web/src/lib/api-client.ts` (interceptors, envelope, pagination helpers)                                          |
| UI                    | shadcn/ui on `radix-ui` 1.8, Tailwind 4.3, next-themes 0.4.6, sonner, lucide-react, cmdk, react-day-picker                                |
| Charts, maps, devices | Recharts 3.11.3; Leaflet 1.9.4 + react-leaflet 5.0.0 + leaflet.markercluster; Web Bluetooth / Web Serial (OBD); ONNX OCR worker           |
| API                   | NestJS 11 (Express), Prisma 7 + PostgreSQL 17, passport-jwt, helmet, pino, Zod pipes; prefix `/api/v1`                                    |

```
Production (branch `production`)                      Self-hosted (`docker-compose.prod.yml`, on `main`)

Browser ──► Cloudflare Pages: static apps/web/dist      Browser ──► Caddy (HTTPS)
  │          _redirects "/* /index.html 200"                         ├─ /api/*  ──► api:3000 (NestJS) ──► postgres
  │          _headers (security + immutable /assets)                 └─ /*      ──► /srv static files,
  │          optional Pages Function /api/* proxy                                   try_files {path} /index.html
  └────────► Render free (Singapore): NestJS API ──► Neon PostgreSQL, Cloudflare R2
             cross-site refresh cookie, SameSite=None
```

CI (`.github/workflows/ci.yml`) runs lint, types, unit, API e2e, web tests and every build. It runs Playwright against `vite preview` of the production build plus the API. It also starts the Docker stack and checks that `GET /garage` returns `<title>AutoMate</title>`.

---

## 2. Existing CSR implementation

### 2.1 Boot sequence

1. Every URL is served `apps/web/index.html`: Pages through `_redirects`, Caddy through `try_files`, and `vite preview` the same way.
2. An inline script reads `localStorage["automate.theme"]` and sets the `dark`/`light` class on `<html>` before first paint. next-themes' own script is disabled (`scriptProps={{ type: "application/json" }}`).
3. `main.tsx` imports the CSS, validates `import.meta.env` (`lib/env.ts`, which throws if `VITE_API_BASE_URL` is missing) and calls `createRoot(#root).render(<App/>)`. Nothing is hydrated.
4. The tree is `App` → `ErrorBoundary` → `AppProviders` (ThemeProvider, QueryClientProvider, TooltipProvider, Toaster) → `RouterProvider` with `createBrowserRouter(routes)`, created once at module level.
5. `SessionGate` (the root route) renders `LoadingState fullScreen` while the session status is `unknown`. Its effect calls `refreshSession()`, which sends `POST /auth/refresh` with the cookie, inside a Web Lock shared across tabs. Only after that call resolves does any page render, guest pages included.
6. `RequireAuth` / `RequireGuest` redirect with `<Navigate>`. Each page is a `lazy` route chunk that fetches its data with TanStack Query hooks after mount.

### 2.2 Routing

- **One registry.** `apps/web/src/app/modules.ts` declares 12 modules: 12 index routes, 36 in-shell child routes and 29 full-page `taskRoutes`, 77 `lazy` imports in total. `apps/web/src/app/router/routes.tsx` maps the registry to routes and adds the 6 auth/public routes, the `/` redirect and the `*` page. The sidebar is built from the same registry.
- **Nested layout:** `SessionGate` → (`RequireGuest` → 4 guest pages) + 2 "either" pages + `RequireAuth` → (task pages) + `AppShell` → shell `errorElement` → module pages.
- **The catch-all `*` lives inside `RequireAuth`.** A signed-out visitor at an unknown URL is sent to `/login`; a signed-in one sees `NotFoundState`. Either way the HTTP status is 200: the hosts return `index.html` for every path.
- No route uses `loader`, `action`, `clientLoader` or `HydrateFallback` exports (grep: 0). The root has `hydrateFallbackElement`, unused today because nothing is hydrated.

### 2.3 State

| State                  | Where                                         | SSR-relevant property                                                                         |
| ---------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Session + access token | `stores/session-store.ts`, module-level store | Memory only. On a shared server it would be shared across requests.                           |
| Regional preferences   | `stores/regional-store.ts`, persisted         | `localStorage["automate.regional"]`; defaults to India (INR, km, L, DD/MM/YYYY, Asia/Kolkata) |
| Active vehicle id      | `stores/vehicle-store.ts`, persisted          | `localStorage["automate.active-vehicle"]`                                                     |
| Theme                  | next-themes + inline script                   | `localStorage["automate.theme"]`; the server can't know it                                    |
| Sidebar open/closed    | cookie `sidebar_state` (path `/`)             | Read with `document.cookie` **during render** (`components/layout/app-shell.tsx:11`)          |
| Server data            | TanStack Query                                | Module-level `QueryClient` singleton                                                          |

### 2.4 Titles and metadata

- `index.html` has a static `<title>AutoMate</title>`, a description, `theme-color`, the manifest and the favicon.
- React 19 `<title>` elements render inside components: `features/auth/components/auth-layout.tsx:40` (every auth page), `components/layout/task-page.tsx:41` (every task page), `features/garage/vehicle-route.tsx:124` and the two report pages. `AppHeader` also sets `document.title` from route handles in an effect.
- There are no Open Graph or Twitter tags, no canonical, no robots directives, no `robots.txt` and no sitemap.

### 2.5 Styling, fonts and static assets

- Tailwind 4 compiles to one CSS file: 160 KB raw, 25 KB gzipped.
- Geist and Geist Mono are bundled from `@fontsource` (self-hosted, no font CDN).
- `apps/web/public/` holds:
  - `favicon.svg` and `manifest.webmanifest` (`start_url: /dashboard`);
  - `sw.js`, which handles Web Push only and caches nothing;
  - the OCR models under `ocr/`;
  - Pages' `_headers` and `_redirects`.

### 2.6 Errors

There are four layers:

1. `AppErrorFallback`: crashes outside the router.
2. The root `errorElement`: errors outside the shell.
3. The shell `errorElement`: page errors and failed lazy chunks, shown inside the shell.
4. `ErrorState` with retry, for failed queries.

Toasts report mutation failures and background refetch failures. The full table is in `frontend.md` §9.

### 2.7 Code splitting

Every page is its own chunk.

- **Maps** load through a second `React.lazy` inside the page (`features/fuel/stations-route.tsx:34`, `station-details-route.tsx:65`, `features/trips/components/lazy-trip-map.tsx:5`).
- **Charts** share one Recharts chunk.
- **The OBD code library** is its own chunk.
- **OCR** runs ONNX Runtime and its models in a module worker.

The build has 286 files.

### 2.8 Build and deploy

- `apps/web` `build` runs `tsc -b && vite build` and writes static `dist/`.
- **Pages** (`production` docs) runs `pnpm --filter "@automate/web..." build`.
- **Docker:** `apps/web/Dockerfile` builds `dist` and copies it into a Caddy image with `deploy/Caddyfile`.
- **Cache headers:** both hosts mark `/assets/*` immutable. Caddy marks `/`, `/index.html`, `/sw.js` and the manifest `no-cache`. Pages' `_headers` has no rule for HTML.

### 2.9 Measured baseline (before)

**Bundle**, verified from a production build of `2b9b543` (`VITE_API_BASE_URL=/api/v1`):

| Item                       | Minified | Gzip (level 9) | Note                                                                                                                        |
| -------------------------- | -------: | -------------: | --------------------------------------------------------------------------------------------------------------------------- |
| Startup chunk `index-*.js` |   864 KB |         268 KB | Budget in `frontend.md` §12 is ~200 KB gzip. Largest sources: react-dom, **zod**, react-router, axios, query-core, date-fns |
| Startup CSS                |   160 KB |          25 KB |                                                                                                                             |
| All JS (286 files)         |        — |         952 KB | Most of it is lazy                                                                                                          |
| Largest lazy chunks        |          |                | Recharts 391 KB / 112 KB gz; OBD code library 533 KB / 74 KB gz; Leaflet 152 KB / 45 KB gz                                  |

The source attribution comes from the sourcemap's original source sizes, so it is approximate. The same numbers appear in PERF-6 of `docs/production-readiness-audit.md`.

**Runtime**, verified: local `vite preview` of that build, Chrome, 390×844, Slow-4G-like network, 4× CPU throttling, median of 5 runs, no API running (Appendix A):

| URL (signed out)   | Ends on     | TTFB |      FCP |      LCP | CLS | JS transferred | Visible text in raw HTML |
| ------------------ | ----------- | ---: | -------: | -------: | --: | -------------: | -----------------------: |
| `/login`           | `/login`    | 6 ms | 2,244 ms | 3,172 ms |   0 |         294 KB |                        8 |
| `/register`        | `/register` | 3 ms | 2,240 ms | 3,036 ms |   0 |         293 KB |                        8 |
| `/forgot-password` | same        | 4 ms | 2,232 ms | 2,964 ms |   0 |         290 KB |                        8 |
| `/dashboard`       | `/login`    | 5 ms | 2,296 ms | 5,212 ms |   0 |         542 KB |                        8 |

Notes:

- **What these numbers leave out.** TTFB is near zero because the server is local. Production adds Cloudflare edge latency, plus the `POST /auth/refresh` round trip to Render before any page renders: up to 70–101 s when the API is asleep (REL-1).
- **Not measured:** signed-in pages (they need a seeded API and an account), INP, and hydration time (nothing hydrates today). Phase 7 measures the same pages, with the same script and conditions, after the change.

---

## 3. Route inventory

These answers are the same for every route, so the tables below leave them out:

- The page is a `lazy` route module that renders after `SessionGate` resolves.
- Data comes from TanStack Query hooks after mount. Each hook goes through a feature service and `request()` / `requestPage()` to the API, sending a bearer token.
- Loading shows skeletons or `LoadingState`. Failed queries render `ErrorState` with retry. Render errors and failed chunks go to the shell's `errorElement`, or the root's outside the shell.
- Every signed-in route has the same access rule: `RequireAuth` in the browser, plus `JwtAuthGuard` and per-user ownership checks (404 for another user's record) on every API call. Frontend guards are convenience only.
- No route builds its list of routes at runtime. Every route comes from `modules.ts` or `routes.tsx`. Routes missing from `frontend.md`'s route tree: `/unsubscribe`, `/expenses/report`, `/trips/report` and `/trips/costs/:costId`.

### 3.1 Public and structural routes

| Path               | Route file                       | Access                  | User data | Today's data                                      | SEO value                      | Static? | Strategy                            |
| ------------------ | -------------------------------- | ----------------------- | --------- | ------------------------------------------------- | ------------------------------ | ------- | ----------------------------------- |
| `/login`           | `auth/login-route.tsx`           | guests (`RequireGuest`) | no        | none until submit                                 | yes: brand + "log in" searches | yes     | **Prerender (SSG)**                 |
| `/register`        | `auth/register-route.tsx`        | guests                  | no        | none until submit                                 | yes                            | yes     | **Prerender (SSG)**                 |
| `/forgot-password` | `auth/forgot-password-route.tsx` | guests                  | no        | none until submit                                 | low                            | yes     | **Prerender (SSG)**                 |
| `/verify-email`    | `auth/verify-email-route.tsx`    | guests                  | no        | the pending address from `sessionStorage`         | none                           | no      | CSR, `noindex`                      |
| `/reset-password`  | `auth/reset-password-route.tsx`  | anyone                  | no        | token in the URL `#hash` (never sent to a server) | none                           | no      | CSR, `noindex`                      |
| `/unsubscribe`     | `auth/unsubscribe-route.tsx`     | anyone                  | no        | token in the URL `#hash`                          | none                           | no      | CSR, `noindex`                      |
| `/`                | `<Navigate to="/dashboard">`     | inside `RequireAuth`    | —         | —                                                 | none                           | —       | unchanged (client redirect)         |
| `*`                | `NotFoundState`                  | inside `RequireAuth`    | —         | —                                                 | none                           | —       | CSR, `noindex` (status: see §18 D5) |

### 3.2 Signed-in routes (77)

All of these are signed-in only and show the user's own data. None has SEO value, none can be static, and the strategy for all is **CSR with `noindex`** (§10). "Vehicle" means the page reads a vehicle: the active one (`useActiveVehicle`), one from the URL, or one through the record it shows. "Browser-only parts" are what would need a client-only boundary if the page were ever server-rendered (§4).

**Dashboard (1)**

| Path         | Route file                      | Layout | Vehicle      | Browser-only parts                                                         |
| ------------ | ------------------------------- | ------ | ------------ | -------------------------------------------------------------------------- |
| `/dashboard` | `dashboard/dashboard-route.tsx` | shell  | all + active | Recharts, dnd-kit edit mode, `beforeunload`, `requestAnimationFrame` focus |

**Garage (4)**

| Path                      | Route file                      | Layout | Vehicle | Browser-only parts                                                           |
| ------------------------- | ------------------------------- | ------ | ------- | ---------------------------------------------------------------------------- |
| `/garage`                 | `garage/garage-route.tsx`       | shell  | all     | —                                                                            |
| `/garage/:vehicleId`      | `garage/vehicle-route.tsx`      | shell  | URL     | clipboard (transfer code), React `<title>`                                   |
| `/garage/new`             | `garage/new-vehicle-route.tsx`  | task   | creates | `window.scrollTo`, `beforeunload` guard                                      |
| `/garage/:vehicleId/edit` | `garage/edit-vehicle-route.tsx` | task   | URL     | scroll spy (`window`, `matchMedia`, `getBoundingClientRect`), `beforeunload` |

**Fuel (5)**

| Path                             | Route file                       | Layout | Vehicle     | Browser-only parts                                                                             |
| -------------------------------- | -------------------------------- | ------ | ----------- | ---------------------------------------------------------------------------------------------- |
| `/fuel`                          | `fuel/fuel-route.tsx`            | shell  | active      | Recharts; `new Date()` in render (`fuel-route.tsx:169`)                                        |
| `/fuel/stations`                 | `fuel/stations-route.tsx`        | shell  | filter      | **Leaflet + markercluster** (lazy); filters in the query string                                |
| `/fuel/stations/:stationId`      | `fuel/station-details-route.tsx` | shell  | via station | **Leaflet** (lazy), Recharts                                                                   |
| `/fuel/new`                      | `fuel/new-fuel-entry-route.tsx`  | task   | active      | geolocation, camera + OCR worker + Cache Storage, `beforeunload`; quick-add query (`?vehicle`) |
| `/fuel/:vehicleId/:entryId/edit` | `fuel/edit-fuel-entry-route.tsx` | task   | URL         | geolocation, camera + OCR worker, `beforeunload`                                               |

**Expenses (16)**

| Path                                    | Route file                           | Layout             | Vehicle     | Browser-only parts                                                   |
| --------------------------------------- | ------------------------------------ | ------------------ | ----------- | -------------------------------------------------------------------- |
| `/expenses`                             | `expenses/expenses-route.tsx`        | shell              | active      | Recharts (monthly trend)                                             |
| `/expenses/transactions`                | `expenses/transactions-route.tsx`    | shell              | filter      | CSV download (`createObjectURL`)                                     |
| `/expenses/transactions/:expenseId`     | `expenses/expense-details-route.tsx` | nested in the list | via expense | `useIsMobile` (sheet vs dialog), attachments (`window.open`)         |
| `/expenses/categories`                  | `expenses/categories-route.tsx`      | shell              | no          | —                                                                    |
| `/expenses/recurring`                   | `expenses/recurring-route.tsx`       | shell              | filter      | —                                                                    |
| `/expenses/budgets`                     | `expenses/budgets-route.tsx`         | shell              | filter      | —                                                                    |
| `/expenses/ownership`                   | `expenses/ownership-route.tsx`       | shell              | filter      | —                                                                    |
| `/expenses/insights`                    | `expenses/insights-route.tsx`        | shell              | filter      | —                                                                    |
| `/expenses/loans/:loanId`               | `expenses/loan-details-route.tsx`    | shell              | via loan    | —                                                                    |
| `/expenses/new`                         | `expenses/new-expense-route.tsx`     | task               | active      | `crypto.randomUUID` client id; quick-add query (`?category&vehicle`) |
| `/expenses/report`                      | `expenses/report-route.tsx`          | task (print)       | filter      | `window.print`, React `<title>`                                      |
| `/expenses/recurring/new`               | `expenses/recurring-form-route.tsx`  | task               | active      | `beforeunload`                                                       |
| `/expenses/recurring/:recurringId/edit` | `expenses/recurring-form-route.tsx`  | task               | URL         | `beforeunload`                                                       |
| `/expenses/loans/new`                   | `expenses/loan-form-route.tsx`       | task               | active      | `beforeunload`                                                       |
| `/expenses/loans/:loanId/edit`          | `expenses/loan-form-route.tsx`       | task               | via loan    | `beforeunload`                                                       |
| `/expenses/:expenseId/edit`             | `expenses/edit-expense-route.tsx`    | task               | via expense | `beforeunload`                                                       |

**Maintenance (22)**

| Path                                             | Route file                                 | Layout             | Vehicle       | Browser-only parts           |
| ------------------------------------------------ | ------------------------------------------ | ------------------ | ------------- | ---------------------------- |
| `/maintenance`                                   | `maintenance/maintenance-route.tsx`        | shell              | active        | Recharts                     |
| `/maintenance/schedules`                         | `maintenance/schedules-route.tsx`          | shell              | filter        | —                            |
| `/maintenance/schedules/:scheduleId`             | `maintenance/schedule-details-route.tsx`   | nested in the list | via schedule  | `useIsMobile`                |
| `/maintenance/history`                           | `maintenance/history-route.tsx`            | shell              | filter        | `useIsMobile` (filters)      |
| `/maintenance/components`                        | `maintenance/components-route.tsx`         | shell              | filter        | —                            |
| `/maintenance/components/:componentId`           | `maintenance/component-details-route.tsx`  | shell              | via component | attachments (`window.open`)  |
| `/maintenance/records/:vehicleId/:recordId`      | `maintenance/record-details-route.tsx`     | shell              | URL           | attachments (`window.open`)  |
| `/maintenance/inspections`                       | `maintenance/inspections-route.tsx`        | shell              | filter        | —                            |
| `/maintenance/inspections/:inspectionId`         | `maintenance/inspection-details-route.tsx` | shell              | via record    | attachments (`window.open`)  |
| `/maintenance/workshops`                         | `maintenance/workshops-route.tsx`          | shell              | filter        | `crypto.randomUUID` (dialog) |
| `/maintenance/workshops/:providerId`             | `maintenance/workshop-details-route.tsx`   | shell              | via record    | `randomUUID` (dialog)        |
| `/maintenance/analytics`                         | `maintenance/analytics-route.tsx`          | shell              | filter        | Recharts                     |
| `/maintenance/planner`                           | `maintenance/planner-route.tsx`            | shell              | active        | —                            |
| `/maintenance/schedules/new`                     | `maintenance/new-schedule-route.tsx`       | task               | active        | `randomUUID`, `beforeunload` |
| `/maintenance/schedules/:scheduleId/edit`        | `maintenance/edit-schedule-route.tsx`      | task               | via schedule  | `beforeunload`               |
| `/maintenance/components/new`                    | `maintenance/new-component-route.tsx`      | task               | active        | `randomUUID`, `beforeunload` |
| `/maintenance/components/:componentId/edit`      | `maintenance/edit-component-route.tsx`     | task               | via component | `beforeunload`               |
| `/maintenance/components/:componentId/replace`   | `maintenance/replace-component-route.tsx`  | task               | via component | `randomUUID`, `beforeunload` |
| `/maintenance/records/new`                       | `maintenance/new-record-route.tsx`         | task               | query         | `randomUUID`, `beforeunload` |
| `/maintenance/records/:vehicleId/:recordId/edit` | `maintenance/edit-record-route.tsx`        | task               | URL           | `beforeunload`               |
| `/maintenance/inspections/new`                   | `maintenance/new-inspection-route.tsx`     | task               | active        | `randomUUID`, `beforeunload` |
| `/maintenance/inspections/:inspectionId/edit`    | `maintenance/edit-inspection-route.tsx`    | task               | via record    | `beforeunload`               |

**Diagnostics, OBD-II (5)**

| Path                           | Route file                          | Layout | Vehicle | Browser-only parts                                                                                                    |
| ------------------------------ | ----------------------------------- | ------ | ------- | --------------------------------------------------------------------------------------------------------------------- |
| `/diagnostics`                 | `diagnostics/diagnostics-route.tsx` | shell  | no      | —                                                                                                                     |
| `/diagnostics/live`            | `diagnostics/live-route.tsx`        | shell  | active  | **Web Bluetooth / Web Serial**, `visibilitychange`, 1 s clock, Recharts                                               |
| `/diagnostics/codes`           | `diagnostics/codes-route.tsx`       | shell  | active  | **Web Bluetooth / Web Serial**; `obdCapabilities()` in a `useState` initializer (`components/connection-card.tsx:48`) |
| `/diagnostics/history`         | `diagnostics/history-route.tsx`     | shell  | active  | —                                                                                                                     |
| `/diagnostics/history/:scanId` | `diagnostics/scan-route.tsx`        | shell  | URL     | scan store                                                                                                            |

**Documents (4)**

| Path                          | Route file                             | Layout | Vehicle      | Browser-only parts                                      |
| ----------------------------- | -------------------------------------- | ------ | ------------ | ------------------------------------------------------- |
| `/documents`                  | `documents/route.tsx`                  | shell  | filter       | —                                                       |
| `/documents/:documentId`      | `documents/document-details-route.tsx` | shell  | via document | `window.open` / `location.assign` to a signed file link |
| `/documents/new`              | `documents/document-form-route.tsx`    | task   | active       | file upload, `randomUUID`, `beforeunload`               |
| `/documents/:documentId/edit` | `documents/document-form-route.tsx`    | task   | via document | file upload, `beforeunload`; `?renew=1`                 |

**Trips (15)**

| Path                               | Route file                       | Layout       | Vehicle  | Browser-only parts                                      |
| ---------------------------------- | -------------------------------- | ------------ | -------- | ------------------------------------------------------- |
| `/trips`                           | `trips/trips-route.tsx`          | shell        | active   | Recharts (distance)                                     |
| `/trips/history`                   | `trips/history-route.tsx`        | shell        | filter   | CSV download                                            |
| `/trips/planner`                   | `trips/planner-route.tsx`        | shell        | filter   | —                                                       |
| `/trips/planner/:planId`           | `trips/plan-details-route.tsx`   | shell        | via plan | **Leaflet** (lazy), attachments                         |
| `/trips/costs`                     | `trips/costs-route.tsx`          | shell        | filter   | —                                                       |
| `/trips/analytics`                 | `trips/analytics-route.tsx`      | shell        | filter   | Recharts                                                |
| `/trips/costs/:costId`             | `trips/cost-redirect-route.tsx`  | shell        | via cost | redirect to the trip                                    |
| `/trips/:tripId`                   | `trips/trip-details-route.tsx`   | shell        | via trip | **Leaflet** (lazy), attachments                         |
| `/trips/new`                       | `trips/new-trip-route.tsx`       | task         | active   | **Leaflet** (trip places), `randomUUID`, `beforeunload` |
| `/trips/plan`                      | `trips/new-plan-route.tsx`       | task         | active   | **Leaflet**, `randomUUID`, `beforeunload`               |
| `/trips/report`                    | `trips/report-route.tsx`         | task (print) | filter   | `window.print`, React `<title>`                         |
| `/trips/planner/:planId/edit`      | `trips/edit-plan-route.tsx`      | task         | via plan | **Leaflet**, `beforeunload`                             |
| `/trips/planner/:planId/itinerary` | `trips/plan-itinerary-route.tsx` | task         | via plan | `beforeunload`                                          |
| `/trips/:tripId/itinerary`         | `trips/trip-itinerary-route.tsx` | task         | via trip | `beforeunload`                                          |
| `/trips/:tripId/edit`              | `trips/edit-trip-route.tsx`      | task         | via trip | **Leaflet**, `beforeunload`                             |

**Analytics, Notifications, Settings, Backup (5)**

| Path                       | Route file                          | Layout | Vehicle | Browser-only parts                                                                                                                                   |
| -------------------------- | ----------------------------------- | ------ | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/analytics`               | `analytics/route.tsx`               | shell  | filter  | Recharts                                                                                                                                             |
| `/notifications`           | `notifications/route.tsx`           | shell  | no      | `useIsMobile`, `new Date()` (snooze state)                                                                                                           |
| `/notifications/reminders` | `notifications/reminders-route.tsx` | shell  | filter  | —                                                                                                                                                    |
| `/settings`                | `settings/route.tsx`                | shell  | all     | Web Push (service worker, `PushManager`), clipboard (calendar feed and quick-add links, `location.origin`), photo resize (canvas), `Intl` time zones |
| `/backup`                  | `backup/route.tsx`                  | shell  | all     | file download/upload, ZIP (fflate)                                                                                                                   |

**Modules named in the brief, and where they actually live:**

- **Vehicle details:** `/garage/:vehicleId`.
- **Fuel station intelligence:** `/fuel/stations` and `/fuel/stations/:stationId`.
- **Service history:** `/maintenance/history`.
- **Calendar feed and email reminders:** settings cards on `/settings`. The feed itself is served by the API (`GET /api/v1/calendar/:token`), not by the web app.
- **Quick actions:** the header "+" menu and the mobile quick-add sheet, plus quick-add links into `/expenses/new` and `/fuel/new` with query parameters. Signed-out users keep the query through `returnTo`.
- **AI Car Assistant (M9):** was dropped (`CLAUDE.md`). Nothing exists to migrate.
- **Public documentation:** lives in the repository as Markdown, not in the web app.

---

## 4. Browser-only dependency audit

The audit searched every non-test file in `apps/web/src` for the APIs and libraries listed in the brief: browser globals, the device and storage APIs, observers, workers, the clock and random values. The results fall into four groups. Only groups A and B matter for server rendering.

### A. Breaks on import in Node (verified by importing them under Node 24)

| Module                                              | Error                   | Where it's imported                                                                                  | Today                                                                         |
| --------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `leaflet`, `react-leaflet`, `leaflet.markercluster` | `window is not defined` | `features/fuel/components/fuel-map.tsx`, `station-map.tsx`, `features/trips/components/trip-map.tsx` | Only reached through `React.lazy`. Never imported during a guest-page render. |

`recharts` and `next-themes` import cleanly in Node (verified). The spike's SSR build of the whole route tree imported without errors (Appendix B).

### B. Runs during render: would throw on the server or render differently from the browser

| Site                                                                                                                                                                                                                           | What happens on a server render                                                                                                                                                                                                                                  | Matters for                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `components/layout/app-shell.tsx:11`: `document.cookie` while rendering                                                                                                                                                        | `ReferenceError`                                                                                                                                                                                                                                                 | every shell page (77)                             |
| `features/diagnostics/components/connection-card.tsx:48` → `obd/capabilities.ts:11` `window.isSecureContext`                                                                                                                   | `ReferenceError`                                                                                                                                                                                                                                                 | `/diagnostics/live`, `/codes`                     |
| `features/fuel/components/fuel-scan.tsx:177`: `navigator.mediaDevices` in a `useState` initializer                                                                                                                             | `ReferenceError`                                                                                                                                                                                                                                                 | fuel add/edit                                     |
| Persisted Zustand stores (`stores/regional-store.ts`, `vehicle-store.ts`)                                                                                                                                                      | The server renders defaults. The browser reads `localStorage`. **Mismatch** for every non-India account and for the active vehicle. Zustand's server snapshot is the store's initial state (verified in the spike: `setState` had no effect on a server render). | every page that formats values or picks a vehicle |
| `stores/session-store.ts`, `lib/query-client.ts`: module-level singletons                                                                                                                                                      | On a shared server, one user's session or cached data could reach another request                                                                                                                                                                                | any runtime SSR                                   |
| `features/auth/reset-password-route.tsx:36`, `unsubscribe-route.tsx:25`: token from the router `location.hash`                                                                                                                 | The hash never reaches a server, so the server renders the "no token" state. **Mismatch**                                                                                                                                                                        | those two pages                                   |
| `features/auth/verify-email-route.tsx:43`: `sessionStorage` (wrapped in try/catch)                                                                                                                                             | The server renders the "no pending address" state. **Mismatch**                                                                                                                                                                                                  | `/verify-email`                                   |
| `hooks/use-mobile.ts`: `useSyncExternalStore` with server snapshot `false`                                                                                                                                                     | Correct pattern, but phones render the desktop layout first, then re-render (layout shift)                                                                                                                                                                       | sidebar, sheets, 9 call sites                     |
| `new Date()` / `Date.now()` while rendering: `utils/format.ts:130`, `fuel/fuel-route.tsx:169`, `maintenance/components/schedule-form.tsx:227`, `garage/components/vehicle-form.tsx:50`, `components/common/date-picker.tsx:58` | Can differ at day, month or year boundaries. `formatDateRange` uses the runtime's local time zone (a server is usually UTC; the account default is Asia/Kolkata)                                                                                                 | the pages that use them                           |
| `components/ui/sidebar.tsx:567`: `Math.random()` skeleton width                                                                                                                                                                | **Mismatch** if the vehicle selector is server-rendered while pending                                                                                                                                                                                            | the shell                                         |
| `crypto.randomUUID()` in `useState` initializers (10 sites, client ids for offline-ready creates)                                                                                                                              | Different id on each side. Harmless while the id isn't rendered into HTML                                                                                                                                                                                        | create forms                                      |
| `components/layout/search-command.tsx:65`: `isMac` at module level (guarded by `typeof`)                                                                                                                                       | The server renders the non-Mac shortcut label                                                                                                                                                                                                                    | the shell                                         |

### C. Effects and event handlers only: safe as they are

- **Device and browser features:**
  - Clipboard: `settings/components/calendar-feed-card.tsx:41`, `quick-add-card.tsx:66`, `garage/components/vehicle-transfer.tsx:80`.
  - Geolocation: `fuel/hooks/use-current-location.ts:32`.
  - Web Bluetooth and Web Serial: `diagnostics/obd/ble-transport.ts`, `serial-transport.ts`.
  - Service worker and push: `notifications/hooks/use-push.ts`.
- **Windows and printing:** `window.print` in both reports; `window.open` in the attachments panel and `documents/hooks/use-documents.ts`.
- **Event listeners:**
  - `beforeunload`: `components/common/unsaved-changes-guard.tsx`, `dashboard/hooks/use-dashboard-layout.ts`.
  - Keyboard: the sidebar, search and edit bar.
  - Page visibility: live data.
- **Animation:** `requestAnimationFrame` on the dashboard.
- **Files and images:** CSV download with `createObjectURL` (`utils/csv.ts`); canvas resize (`utils/image.ts`).
- **Workers and caches:** the OCR `Worker` and Cache Storage (`fuel/scan.ts`, `fuel/ocr/reader.worker.ts`).
- **Other:** `document.title` (`app-header.tsx:24`), the sidebar cookie write, and the Web Lock in `lib/api-client.ts:100` (guarded).

### D. Not present

- WebSockets, EventSource and IntersectionObserver.
- Third-party scripts (analytics, tag managers, chat widgets).
- AI streaming interfaces.

### Theme

The theme lives in `localStorage`, so no server can know it. Any server-produced HTML must keep `index.html`'s pre-paint script. React must hydrate into `#root`, not `document`, so that the class that script sets on `<html>` is never compared during hydration.

---

## 5. Authentication architecture

| Piece           | How it works today                                                                                                                                                                                                                                          | Source                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Access token    | HS256 JWT, 2 h, `{ sub, sid }`, issuer and audience checked. **Kept in memory only** and sent as `Authorization: Bearer`. Every API request also checks its session row, so revocation is immediate.                                                        | `modules/auth/auth.constants.ts`, `stores/session-store.ts` |
| Refresh token   | 256-bit opaque value in the httpOnly cookie `automate_rt`, **`Path=/api/v1/auth`**. `Secure` in production. `SameSite` from `REFRESH_COOKIE_SAMESITE`: `lax`, or `none` on Pages + Render (different sites).                                                | `modules/auth/refresh-cookie.service.ts:24`                 |
| Rotation        | Every `POST /auth/refresh` rotates the token. **If a rotated-out token comes back, the session is deleted** (reuse detection). Tabs take turns through a Web Lock so they never race each other.                                                            | `authentication.md` §1, `lib/api-client.ts:99`              |
| Session restore | One refresh per page load, run by `SessionGate`, before any route renders                                                                                                                                                                                   | `app/router/guards.tsx:10`                                  |
| CSRF            | Cookie routes refuse an `Origin` outside `FRONTEND_URL` (`TrustedOriginGuard`). The cookie never reaches other routes (path). Every other route is bearer-only, so it is immune to CSRF by construction.                                                    | `modules/auth/guards/trusted-origin.guard.ts`               |
| Authorization   | Global `JwtAuthGuard`, secure by default. `@Public()` only on auth, health, the calendar feed (token in the path), email unsubscribe, local storage links and the internal dispatch. Ownership is checked in every service (404 for another user's record). | `security.md` §1–2                                          |
| Production      | `*.pages.dev` + `*.onrender.com` are different sites, so the refresh cookie is third-party and Safari drops it. The optional Pages Function proxy makes `/api/*` first-party.                                                                               | `production:docs/architecture/deployment.md` §2a            |

**What this means for SSR**

1. **A page server never sees a credential.** The browser sends `automate_rt` only to `/api/v1/auth/*`. In the production default it belongs to the API's site, not the web's. The access token exists only in the memory of the tab.
2. **Authenticating HTML requests is an auth redesign, not a configuration change.** There are two ways to do it, and each changes a security control:
   - **Option (a): widen the refresh cookie to `Path=/` and rotate it inside the page server on every HTML load.** Rotation plus reuse detection would then sign people out whenever two requests carry the same cookie: parallel tabs, link prefetch, a reload during a slow response. The Web Lock that prevents this only exists inside a browser.
   - **Option (b): add a second, non-rotating web session cookie (a backend-for-frontend pattern).** That is a new long-lived credential with its own revocation path. Any API route that accepts it becomes cookie-authenticated, so it needs CSRF protection that the bearer-only design doesn't need today.
3. **The recommended architecture (§9) needs none of this.** Prerendered pages are built with no session, and the signed-in app keeps today's auth exactly.

---

## 6. Data-fetching architecture

- **Path of a request:** component → feature hook (`useQuery` / `useMutation`) → feature service → `request()`, `requestPage()` or `requestAllPages()` (`lib/api-client.ts`) → Axios. Components never call the API directly.
- **Response envelope:** `{ success, message, data, meta }`. Lists are always paginated (`meta.page`, `pageSize`, `total`, `totalPages`).
- **Errors:** every rejection is normalised to `ApiError`. A 401 from a non-auth route triggers one shared refresh, then the request is replayed. Requests time out after 15 s.
- **Cache:** one module-level `QueryClient`.
  - `staleTime` 60 s, `gcTime` 5 min.
  - Retries only on network, timeout, 429 and 5xx errors.
  - Refetch on window focus and on reconnect.
  - Query keys are namespaced per feature.
- **Value formats:** the API already sends money, fuel and other decimals as **strings**, and dates as ISO strings or `"YYYY-MM-DD"`. `utils/format.ts` formats them with the account's regional preferences and time zone (`frontend.md` §8).
- **No loaders.** No route fetches before render. Every page fetches after mount.

**What this means for SSR.** For runtime SSR, every page would need:

- a per-request `QueryClient`;
- server prefetch with the user's access token, which runs straight into §5;
- `dehydrate` / `HydrationBoundary`;
- an escaping serializer (TanStack's SSR guide warns that `JSON.stringify` alone is an XSS risk);
- a `staleTime` above 0 so the client doesn't refetch right after hydration.

The DTOs are already JSON-native (decimals and dates as strings), so serialization would be simple. Authorization would not. For the recommended prerender, guest pages hold no query data, so nothing is dehydrated beyond React Router's empty `loaderData`.

---

## 7. Hosting and deployment compatibility

| Target                                             | Today                                                          | Runtime SSR possible?                                                                                                                                                                                                                                                                                                                                                                                                | Prerendered static HTML (recommended)                                                                                                                                                           |
| -------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Cloudflare Pages** (production web)              | Static `dist`, `_redirects`, `_headers`, one optional Function | Technically yes, through Pages Functions on the Workers runtime (V8 isolates with a partial Node API, `nodejs_compat`). **Free plan: 100,000 requests/day and 10 ms CPU per request.** Cloudflare's limits page says SSR typically uses 10–20 ms. Cloudflare now recommends Workers with static assets for new SSR apps, and its Vite plugin isn't supported on Pages. Static asset requests are free and unlimited. | Yes, as today: static files, free and unlimited. How `/login` maps to a file (`login.html` vs `login/index.html`, and trailing-slash redirects) must be checked so URLs don't change (Phase 6). |
| **Cloudflare Workers + static assets**             | not used                                                       | Yes. React Router framework mode is documented there (`@cloudflare/vite-plugin`). The same 10 ms free CPU limit applies, so in practice it needs Workers Paid, which conflicts with "keep it free initially" (`TECH_STACK.md` §9).                                                                                                                                                                                   | n/a                                                                                                                                                                                             |
| **Render free** (production API)                   | NestJS API                                                     | A Node SSR service is possible, but **750 free instance hours per workspace per month: one always-on service uses about 744**, so the API and an SSR service can't both stay awake. A sleeping service takes about a minute to start: 70–101 s measured for the API (REL-1). 0.1 CPU, 512 MB.                                                                                                                        | n/a                                                                                                                                                                                             |
| **Self-hosted Docker** (`docker-compose.prod.yml`) | Caddy serves `dist` and proxies `/api`                         | Easy: add a Node container and `reverse_proxy` to it. It costs a process and memory on the user's server.                                                                                                                                                                                                                                                                                                            | Yes, with one Caddyfile change: `try_files {path} {path}.html /index.html`, plus header rules                                                                                                   |
| **CI**                                             | Playwright against `vite preview`; Docker smoke test           | Would need a server process in the browser job                                                                                                                                                                                                                                                                                                                                                                       | `vite preview` serves files from `dist`; to be checked for `.html` resolution in Phase 6                                                                                                        |

**Caching today:**

- Cloudflare does not cache responses that carry `Cache-Control: private`, `no-store`, `no-cache` or `max-age=0`, or a `Set-Cookie` header.
- API responses depend on the `Authorization` header. Render has no edge cache.
- So private data does not reach a shared cache today, and the recommended change keeps it that way: no new HTML depends on a user.

**Conclusion.**

- **Runtime SSR on the current production stack** means one of three things: paying for Workers, moving the web to a different host, or accepting minute-long cold starts on HTML. And signed-in SSR would still wait for the API to wake.
- **Build-time prerendering** fits all three deployment paths (Pages, Docker, CI) with no new runtime.

---

## 8. SSR architecture comparison

**The four options**

| #   | Option                                                              | What's server-rendered                                                                                        |
| --- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1   | Full runtime SSR for all routes                                     | All 83 pages, at request time, with the user's data                                                           |
| 2   | Hybrid runtime SSR + CSR                                            | Public pages and the signed-in shell (layout and skeletons) at request time. Data still loads in the browser. |
| 3   | Runtime SSR for public pages, CSR for signed-in pages               | 3–6 public pages at request time                                                                              |
| 4   | Build-time prerender (SSG) of public pages, CSR for signed-in pages | 3 public pages (later 6), once per build                                                                      |

**How they compare**

| Criterion                      | 1                                                                              | 2                                                                                          | 3                                                    | 4 (recommended)                                                    |
| ------------------------------ | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ | ---------------------------------------------------- | ------------------------------------------------------------------ |
| SEO gain                       | Same as 4: private pages must be `noindex` anyway                              | Same as 4                                                                                  | Same as 4                                            | Public pages get real HTML and metadata                            |
| Public-page FCP/LCP            | Better than today                                                              | Better                                                                                     | Better, but runtime TTFB (and cold starts on Render) | Better, and served from the CDN with no runtime                    |
| Signed-in FCP/LCP              | Real content in the HTML, but TTFB waits for the API, which may be asleep      | Skeleton in the HTML; content still after hydration and fetch                              | unchanged                                            | unchanged (separate items in §9.4)                                 |
| Auth changes                   | **Required** (§5): a security redesign                                         | **Required** to choose shell or redirect on the server, or it renders a shell for everyone | none                                                 | none                                                               |
| Hosting                        | Paid Workers or a new host; API always awake                                   | Paid Workers or a new host                                                                 | Paid Workers or a new host                           | **No change**                                                      |
| Hydration and browser-API work | All of §4 A–B across 77 pages, persisted stores moved to cookies or the server | Shell-level §4 B (cookie, `use-mobile`, stores, skeleton)                                  | Guest pages only                                     | Guest pages only                                                   |
| Private-data leak surface      | New: per-request state, caches, `Vary`, serialized state                       | Some                                                                                       | None (no user data)                                  | None: built with no session                                        |
| New dependencies               | Likely `@react-router/dev` + adapter, a safe serializer                        | Same                                                                                       | Same or a custom server                              | **None** (`react-dom/server` and `react-router` already installed) |
| Size                           | XL                                                                             | L                                                                                          | M–L                                                  | M                                                                  |
| Fits "free services only"      | No                                                                             | No                                                                                         | No                                                   | Yes                                                                |

**Mechanisms for option 4**

| Mechanism                                                                                                                                                                                            | For                                                                                                                                                                                                                                                                                                | Against                                                                                                                                                                                                                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **4a. Data mode + a build-time prerender script** (`createStaticHandler`, `createStaticRouter`, `StaticRouterProvider`, `react-dom/server`; `hydrateRoot` with `hydrationData` on prerendered pages) | Keeps `routes.tsx`, the module registry, `App.tsx` and the test helpers. These are React Router's documented "custom framework" APIs, not marked unstable. **The spike showed they resolve our `lazy` routes, render the real guest pages and return 404 for unknown paths.** No new dependencies. | About 100–150 lines of our own build code to maintain. `lazy` on the server isn't stated in the docs (verified only by the spike). Head tags need handling (React 19 renders `<title>` in place unless React renders the whole document).                                                                                                                                                         |
| **4b. Framework mode, `ssr: false` + `prerender: [...]`**                                                                                                                                            | The official, documented prerender with an SPA fallback file. `meta` exports per route. An upgrade path to runtime SSR later.                                                                                                                                                                      | Replaces `main.tsx`, `App.tsx`, `index.html` (→ `root.tsx`) and `routes.tsx` (→ `routes.ts` with file paths, so the registry must be split into nav data and route config). New dev dependencies (`@react-router/dev`, `@react-router/node`). It changes the boot path of all 83 pages to improve 3. Cloudflare's Vite plugin doesn't support SPA mode (we'd deploy the static output, as today). |
| Other frameworks (Next.js, TanStack Start, Astro)                                                                                                                                                    | —                                                                                                                                                                                                                                                                                                  | Rewriting routing for 83 pages; no capability we need that 4a lacks. Ruled out.                                                                                                                                                                                                                                                                                                                   |

---

## 9. Recommendation

### 9.1 The architecture

**Option 4 with mechanism 4a**, falling back to 4b if Phase 1 finds a blocker:

1. **The build** keeps `vite build` for the client and adds a server build of a new `entry-server.tsx`. A prerender script renders each public path with `createStaticHandler` + `StaticRouterProvider` and writes a static HTML file next to `index.html`. Each file gets that page's head tags (title, description, canonical, Open Graph, Twitter, robots) and React Router's escaped hydration data.
2. **In the browser,** `main.tsx` calls `hydrateRoot` when the page was prerendered, after loading the matched `lazy` routes so the first client render equals the HTML. It calls `createRoot` as today otherwise. It mounts into `#root`, so the theme script keeps owning `<html>`.
3. **Guest pages stop waiting for the session.** `SessionGate` holds back only the signed-in part of the tree. Guest pages render at once. `RequireGuest` moves a signed-in visitor on as soon as the refresh succeeds. This is required for prerendering, because the build has no session. It also removes the cold-API wait from `/login`.
4. **Signed-in pages are unchanged.** They are served by the SPA fallback (`index.html`, now `noindex`) and render in the browser exactly as today.
5. **Pages:**
   - Prerendered: `/login`, `/register` and `/forgot-password`.
   - Prerendered once they are built: `/terms`, `/privacy` and `/support` (production-readiness audit P0-3), with no extra infrastructure.
   - Client-rendered and `noindex`: `/verify-email`, `/reset-password` and `/unsubscribe` (§10).

### 9.2 Why

- **It gets every benefit SSR can give AutoMate.** The only content a crawler or a link preview should see is public. With this change it sees real HTML, a title and a description, served from a CDN at static-file speed.
- **It removes the three largest risks.**
  - **No auth redesign:** the build has no session, so no private data and no token can reach the HTML.
  - **No runtime to host:** Pages and Docker serve files, as today.
  - **No hydration work on the 77 data pages.**
- **It's the smallest change that meets the goal.**
  - The existing route tree and registry stay.
  - No dependency is added.
  - The spike shows the module graph already loads in Node.
- **It's reversible.** The SPA fallback still serves every route, and removing the prerender step restores today's output.

### 9.3 If you still want runtime SSR for the signed-in app

These have to be in place first, in this order. Each one is a decision and a project of its own. A rough, low-confidence estimate is 4–8 weeks in total, against about 1–2 weeks for §9.1.

1. **An always-awake API.** Otherwise every HTML request can wait about a minute (REL-1).
2. **A runtime host that can render within its limits:**
   - Workers Paid; or
   - a paid or always-on Node host; or
   - self-hosted Docker only.
3. **An auth redesign** (§5, option a or b), with its own security review:
   - a session cookie the page server receives;
   - CSRF protection for every cookie-authenticated route;
   - a grace window or a different design for rotation and reuse detection;
   - `Cache-Control: private, no-store` and `Vary: Cookie` on every authenticated response.
4. **Per-request state:**
   - a new `QueryClient` and session store per request;
   - prefetch on the server and `dehydrate` with an escaping serializer;
   - regional preferences and the active vehicle in cookies or loaded on the server, instead of `localStorage`.
5. **Client-only boundaries** for every §4 A–B site: maps, OBD, camera and OCR, push, `document.cookie` in render, the skeleton's `Math.random`, and the clock and time zone in render.
6. **Probably React Router framework mode** (4b with `ssr: true`), which handles document rendering, data and headers for you.

### 9.4 Related findings outside the SSR scope (not part of the plan unless you approve them)

These come from the baseline measurements and affect FCP and LCP more than SSR would. They are listed so they can be scheduled on purpose, not folded silently into this migration.

- **P1. Startup chunk 268 KB gzipped (budget about 200 KB).** The whole of `zod` is in it, although `env.ts` uses `zod/mini` to keep it out. Something on the startup path imports full Zod schemas from `@automate/shared`. This is the same item as audit PERF-6.
- **P2. Signed-out deep links download the target page first.** React Router loads the matched route's `lazy` chunk before `RequireAuth` redirects: 542 KB of JS and an LCP of 5.2 s for `/dashboard`.
- **P3. REL-1 from the production-readiness audit.** Every signed-in page waits on `POST /auth/refresh`, which goes to a free API that may be asleep. §9.1 item 3 removes this wait from the guest pages only.

---

## 10. Route-by-route rendering strategy

| Strategy                              | Routes                                                                             | Why                                                                                                                                                                                                                                                              | HTTP behaviour and headers                                                                                                    |
| ------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **Prerender (SSG)**                   | `/login`, `/register`, `/forgot-password` (later `/terms`, `/privacy`, `/support`) | Public. The same for every visitor, with no data. Real content for crawlers and link previews (the auth layout's own copy: "Know your car, track every rupee, stay ahead of service."). The spike rendered all three.                                            | 200. `Cache-Control: no-cache` (revalidate, so a deploy is never served stale HTML that points at deleted assets). Indexable. |
| **CSR, `noindex`: public exceptions** | `/verify-email`, `/reset-password`, `/unsubscribe`                                 | Their content depends on state the server can never see (`sessionStorage`, the `#token`). Prerendering would show the wrong state and cause a hydration mismatch. Keeping the token in the hash, away from servers and logs, is a security property to preserve. | 200 from the SPA fallback; `noindex`                                                                                          |
| **CSR, `noindex`: signed-in**         | All 77 routes in §3.2, plus `/` and `*`                                            | Private data only (no SEO value, and they must never sit in a shared cache). The server can't authenticate (§5). Hosting can't render at request time within the free tiers (§7). Heavily browser-bound (§4).                                                    | 200 from the SPA fallback (`index.html`, `noindex`, `no-cache`). Unknown-path status is decision D5.                          |

**Metadata for each prerendered page.** All values are build-time constants:

- **Title:** the existing `<title>`, e.g. "Log in · AutoMate".
- **Description:** from existing copy.
- **Canonical, `og:url` and the sitemap entry:** need the public origin, from a new optional build-time variable. They are omitted when it's unset, so self-hosted builds still work (D4).
- **`og:title`, `og:description`, `og:type=website`, `twitter:card`.**
- **`og:image`:** needs a raster image, which doesn't exist yet. Most crawlers don't use SVG. Under the Stitch-first rule this is a design task (D4).
- **`robots: index, follow`.**

**Site-wide:**

- `robots.txt`: allow, with a pointer to the sitemap.
- `sitemap.xml`: lists only the prerendered pages.
- The SPA shell carries `<meta name="robots" content="noindex">`.
- Structured data: none. No page has content it would describe truthfully.

---

## 11. Security risks and mitigations

| Risk                                                                                         | Applies to            | Mitigation                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private data or tokens in prerendered HTML                                                   | Option 4              | Impossible by construction: the build runs with no session and no API calls. A build check fails if the prerendered HTML contains anything but empty `loaderData`, or any of `accessToken`, `Bearer` or `automate_rt`. |
| Secrets in HTML or JS                                                                        | All                   | Unchanged: only `VITE_*` variables reach the client. The prerender script reads no server env. The new public-origin variable is public by nature.                                                                     |
| XSS through serialized state                                                                 | Option 4              | React Router's hydration data is emitted as an escaped `JSON.parse("…")` string (verified in the spike). Nothing else is serialized.                                                                                   |
| Shared caching of personal HTML                                                              | All                   | Option 4 serves no per-user HTML. Every HTML file is `no-cache`. API responses are unchanged (Authorization-bound; Cloudflare skips `private`/`no-store` and JSON by default).                                         |
| Reset and unsubscribe tokens reaching a server                                               | Option 4              | Those pages stay CSR; the token stays after `#`.                                                                                                                                                                       |
| Open redirect after sign-in                                                                  | Option 4              | `returnTo` is unchanged (same-site paths only).                                                                                                                                                                        |
| A signed-in user briefly sees a guest page                                                   | Option 4, §9.1 item 3 | A visible flash only. No data is exposed; the redirect follows the refresh as today.                                                                                                                                   |
| Cross-request leaks (module singletons), CSRF on cookie auth, refresh rotation races, `Vary` | Options 1–3           | §9.3 items 3–4. This is the main reason not to choose them now.                                                                                                                                                        |
| No CSP on the web app today                                                                  | All                   | Out of scope; noted only. If a CSP is added later, the inline theme script and the hydration script need hashes or a nonce.                                                                                            |

---

## 12. Migration phases and dependencies (for option 4)

Each phase is one pull request against `main`. It ends with its checks green and a summary, and waits for your approval. `production` takes `main` by a merge commit, as usual.

| Phase                              | Work                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Depends on | Checks                                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **1. SSR foundation**              | **Start with a spike:** prerender `/login` from the real tree with the gate change. Stop and report if it fails, and go to 4b. Then: `entry-server.tsx` (build time only); the prerender script (dev and production use the same code, run after `vite build`); the head-tag strategy (React's in-body `<title>` vs the template head); `main.tsx` hydrates prerendered pages after loading their matched `lazy` routes and creates the root otherwise. | approval   | typecheck, lint, unit tests; prerendered `login.html` contains the form; no hydration warnings in the Playwright console       |
| **2. Routing and data loading**    | The `SessionGate` split (guest pages don't wait). The list of prerendered paths, kept next to `routes.tsx`. Any redirect or 404 handling decided in D5. No server data loading: the public pages have none.                                                                                                                                                                                                                                             | 1          | `app.test.tsx` session-restore tests updated; signed-in visitor on `/login` is moved on; signed-out deep link keeps `returnTo` |
| **3. Authentication and security** | No auth change. Add the leak check from §11 to the build or CI. Review cache headers for every HTML file.                                                                                                                                                                                                                                                                                                                                               | 2          | the build check fails on a planted token; header review on both hosts                                                          |
| **4. Page migration**              | Make the three guest pages render the same on the server and in the browser (no browser API during render; the spike suggests none is needed). Keep the CSR exceptions. No change to the 77 signed-in pages.                                                                                                                                                                                                                                            | 1–2        | `auth-pages.test.tsx`; Playwright: type before hydration, then submit; e2e `smoke.spec.ts` sign-up still works                 |
| **5. SEO and performance**         | Head tags (§10), `robots.txt`, `sitemap.xml`, `noindex` on the shell, the optional public-origin variable, and the OG image after its Stitch design. P1/P2 only if you approve them (D6).                                                                                                                                                                                                                                                               | 4, D4      | HTML check for every tag; link-preview check against the deployed preview                                                      |
| **6. Production deployment**       | Prerender goes into `apps/web` `build`, so Pages, Docker and CI pick it up with **no build-command change**. Caddyfile: `try_files {path} {path}.html /index.html` plus header rules. Pages: confirm file-to-URL mapping without trailing-slash redirects, and `_headers` for HTML and `X-Robots-Tag`. Docker smoke test. **No deploy without your approval.**                                                                                          | 5          | Docker CI job; a Pages preview deployment checked by hand; `/login`, `/garage/<id>` and an unknown path on both hosts          |
| **7. Validation and docs**         | Re-run Appendix A's measurement (the script is committed in this phase if you agree); compare with §2.9. Full Playwright suite, console free of hydration errors. Docs: new `docs/architecture/rendering.md`; `frontend.md` §2, §4 and §12; `self-hosting.md`; `environment-variables.md`; on `production`, `deployment.md` only if hosting steps change.                                                                                               | 6          | before/after table with real numbers; everything in `pnpm check` green                                                         |

---

## 13. Potential breaking changes

| Change                                               | Effect                                                                                                     | Handling                                                       |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Guest pages render before the session is known       | A signed-in user who opens `/login` sees the form briefly, then moves on (today: a loader, then moves on)  | Decision D3                                                    |
| The build gains a server bundle and a prerender step | `pnpm build` takes a little longer. A failing prerender fails the build.                                   | Intended: it catches regressions                               |
| New HTML files beside `index.html`                   | A host that resolved `/login` differently could change the URL (trailing slash) or serve the shell instead | Phase 6 checks both hosts and `vite preview`                   |
| `noindex` on the SPA shell                           | Signed-in URLs can't be indexed (they can't be today either: they redirect to `/login`)                    | Intended                                                       |
| Hydration on three pages                             | A mismatch would log a recoverable error and re-render on the client                                       | Playwright console check; no global `suppressHydrationWarning` |
| URLs, auth, API, database                            | **No change**                                                                                              | —                                                              |

---

## 14. Rollback strategy

- **Code:** each phase is one merge commit on `main`, and `git revert -m 1 <merge>` undoes it. The prerender is additive. Without it, the build output is today's `dist` (plus the `noindex` meta if Phase 5 has shipped).
- **Cloudflare Pages:** Pages keeps every deployment. "Rollback to this deployment" restores the previous one at once, before or after a revert.
- **Docker:** rebuild from the previous commit (`docker compose -f docker-compose.prod.yml up -d --build`). Nothing about the data changes.
- **Data and auth:** nothing to roll back. Option 4 touches no schema, cookie or token.
- **Rule:** if a deployed prerendered page misbehaves, rolling back Pages first and reverting second takes minutes. No other system depends on the new files.

---

## 15. Estimated complexity

Rough estimates for one developer who knows the codebase. They exclude review time and the design time for the OG image.

| Phase                              | Size  | Estimate                  | Main uncertainty                                                          |
| ---------------------------------- | ----- | ------------------------- | ------------------------------------------------------------------------- |
| 1. Foundation (+ spike)            | M     | 2–3 days                  | Head tags with React 19 `<title>`; loading `lazy` routes before hydration |
| 2. Routing                         | S     | 0.5–1 day                 | The `SessionGate` split and its tests                                     |
| 3. Security                        | S     | 0.5 day                   | —                                                                         |
| 4. Pages                           | S     | 0.5–1 day                 | Hydration of the three forms                                              |
| 5. SEO and performance             | M     | 1–2 days                  | OG image design (Stitch); P1/P2 add 1–3 days if approved                  |
| 6. Deployment                      | S     | 0.5–1 day                 | Pages file-to-URL mapping                                                 |
| 7. Validation and docs             | M     | 1–2 days                  | —                                                                         |
| **Total, option 4**                | **M** | **6–10 days**             |                                                                           |
| Runtime SSR (§9.3), for comparison | XL    | 4–8 weeks, low confidence | The auth redesign and the host change, each with its own approval         |

---

## 16. Files likely to be created, modified or removed (option 4)

**Created**

- `apps/web/src/entry-server.tsx`: the build-time renderer.
- `apps/web/scripts/prerender.ts` (or `.mjs`): renders the public paths into `dist`, plus `sitemap.xml`.
- `apps/web/public/robots.txt`.
- `apps/web/public/og-image.png`: after its Stitch design (D4).
- A test of the prerender output (no private data; expected tags and content).
- `docs/architecture/rendering.md`.

**Modified**

- `apps/web/src/main.tsx`: hydrate prerendered pages, create the root for the rest.
- `apps/web/src/app/router/guards.tsx` and `routes.tsx`: guest pages outside the session wait; the prerender list.
- `apps/web/src/app/app.test.tsx`: session-restore expectations.
- `apps/web/index.html`: `noindex` on the shell; head placeholders if needed.
- `apps/web/package.json`: the `build` script runs the server build and the prerender.
- `apps/web/public/_headers`: HTML cache rules and `X-Robots-Tag`.
- `deploy/Caddyfile`: `try_files` with `.html`, and the same header rules.
- Possibly `features/auth/components/auth-layout.tsx`: head data.
- Possibly `apps/web/vite.config.ts`: only if the SSR build needs settings the CLI flag can't give.
- `.github/workflows/ci.yml`: only if the leak check runs there rather than in the build.
- Docs: `frontend.md`, `self-hosting.md`, `environment-variables.md`, `docs/README.md`. On `production`: `docs/architecture/deployment.md` only if Pages settings change.

**Removed**

- None.

**Not touched:** the API, the Prisma schema and migrations, `packages/shared`, `render.yaml`, the Pages Function, auth, and the 77 signed-in pages.

---

## 17. Areas of significant risk

1. **Choosing runtime SSR for signed-in pages without the §9.3 prerequisites.** On today's stack, TTFB would get worse, not better. Any shortcut around §5 would weaken auth. This is the single biggest risk in the brief as written.
2. **Hydration of persisted client state, if SSR ever goes beyond guest pages.** Regional preferences and the active vehicle live in `localStorage`, so every non-India account would mismatch.
3. **Host URL mapping for new HTML files.** Trailing-slash redirects on Pages would silently change `/login`. Phase 6 must test this on a preview deployment.
4. **The undocumented `lazy` + static handler path.** It works in 8.5.3 (spike), but a future React Router release could change it. Mitigations: the prerender test in CI, and 4b as the documented fallback.
5. **The OG image and copy.** These are design and content work under the Stitch-first rule, not engineering. Without them, link previews show text only.

---

## 18. Decisions needed

| #   | Decision                                                                                                                                                           | Recommendation                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| D1  | Architecture: **option 4** (prerender public pages, CSR for signed-in pages) instead of full runtime SSR                                                           | Option 4. Revisit runtime SSR only after §9.3 items 1–3 are decided.                        |
| D2  | Mechanism: **4a** (data mode + prerender script) or **4b** (framework mode, `ssr: false` + `prerender`)                                                            | 4a, falling back to 4b if the Phase 1 spike fails                                           |
| D3  | Guest pages render before the session check (a signed-in user sees `/login` briefly)                                                                               | Yes. Prerendering requires it, and it removes the cold-API wait from `/login`.              |
| D4  | Public origin for canonical, `og:url` and the sitemap (variable name and production value), and whether to design an OG image now                                  | An optional build-time variable, omitted when unset; OG image designed in Stitch in Phase 5 |
| D5  | Unknown URLs: keep the SPA fallback (200 + `noindex`, today's behaviour) or return a real 404 through host rules listing the route patterns                        | Keep 200 + `noindex` for now; a 404 would require route lists in both host configs          |
| D6  | Include the performance items P1 (startup chunk) and P2 (signed-out deep links) from §9.4 in Phase 5                                                               | Your call. Each is independent of SSR and separately measurable.                            |
| D7  | A public landing page at `/` (today `/` redirects to `/dashboard`). This is the real SEO surface, but it's a product and URL decision, not part of this migration. | Not proposed. Decide separately.                                                            |

---

## Appendix A. Measurement method

- **Build:** `VITE_API_BASE_URL=/api/v1 vite build` of `2b9b543` into a temporary folder. Sizes come from the files, gzip level 9. A second build with sourcemaps gave the per-package attribution (original source sizes, so approximate).
- **Server:** `vite preview` of that build on `localhost`. No API was running, so `/auth/refresh` failed fast and the visitor was treated as signed out.
- **Browser:** Chrome through Playwright, a fresh context per run, 390×844 viewport.
- **Throttling** (CDP), roughly Lighthouse's "Slow 4G" plus a mid-tier phone:
  - 150 ms latency;
  - 1.6 Mbit/s down and 750 kbit/s up;
  - 4× CPU slowdown.
- **Metrics:** each value is the median of 5 runs.
  - TTFB: `responseStart` from Navigation Timing.
  - FCP: from Paint Timing.
  - LCP and CLS: buffered `PerformanceObserver` entries.
  - JS transferred: the sum of `transferSize` for `.js` resources.
  - "Visible text in raw HTML": the response body with scripts and tags removed.
- **Limits:** no production network, no edge latency, no cold API, no signed-in pages, no INP. Phase 7 repeats exactly this, then adds a signed-in run against a seeded local API.

## Appendix B. Spikes run during the audit

All spike code lived outside tracked files and was deleted afterwards; `git status` was clean at the end.

1. **React Router 8.5.3 static handler with a `lazy` route (plain Node):**
   - `createStaticHandler().query()` resolved the `lazy` module, and `renderToString(StaticRouterProvider)` rendered its content.
   - The hydration data came out as `window.__staticRouterHydrationData = JSON.parse("…")`.
   - An unknown path returned `statusCode` 404.
2. **The real app's route tree under a Vite SSR build** (`vite build --ssr` of a throwaway entry rendering `AppProviders` + `StaticRouterProvider` + `routes`):
   - The whole module graph imported in Node with no errors.
   - With `SessionGate` in place, every path rendered only "Loading AutoMate…". Zustand serves initial state on the server, so a store `setState` before rendering had no effect.
   - With the root element replaced by a plain `Outlet`, the guest pages rendered their full content and React 19 `<title>`.
   - Signed-in paths hit `RequireAuth`'s `<Navigate>`, which a static router ignores, so they rendered empty.
   - `/nope` returned 200, because the `*` route sits inside `RequireAuth`.
   - Render times were 13–61 ms per guest page and about 0.5 s for `/dashboard`'s first load, which includes module loading. These are local Node timings, not a Workers measurement.
3. **Libraries imported under Node 24:** `leaflet` and `react-leaflet` throw `window is not defined`; `recharts` and `next-themes` import cleanly.

## Appendix C. Sources (read 10/12/2026)

- React Router:
  - Modes: https://reactrouter.com/start/modes
  - Pre-rendering: https://reactrouter.com/how-to/pre-rendering
  - SPA mode: https://reactrouter.com/how-to/spa
  - Custom framework (data-mode SSR): https://reactrouter.com/start/data/custom
  - `createStaticHandler`: https://reactrouter.com/api/data-routers/createStaticHandler
  - Migrating from `RouterProvider`: https://reactrouter.com/upgrading/router-provider
  - Deploying: https://reactrouter.com/start/framework/deploying
  - Adapters: https://reactrouter.com/api/other-api/adapter
  - Changelog (v8.0.0 baseline; latest 8.5.4): https://reactrouter.com/changelog
- React:
  - `hydrateRoot` (mismatch causes, two-pass rendering, `suppressHydrationWarning` limits): https://react.dev/reference/react-dom/client/hydrateRoot
  - Server APIs: https://react.dev/reference/react-dom/server
  - `prerender`: https://react.dev/reference/react-dom/static/prerender
- TanStack Query:
  - SSR guide (a per-request client; "NEVER" a shared one; `staleTime` above 0; escaping): https://tanstack.com/query/v5/docs/framework/react/guides/ssr
  - Advanced SSR: https://tanstack.com/query/v5/docs/framework/react/guides/advanced-ssr
- Vite:
  - SSR guide (middleware mode, separate client and server builds, `ssr.noExternal`): https://vite.dev/guide/ssr
- Cloudflare:
  - Pages Functions and pricing: https://developers.cloudflare.com/pages/functions/
  - Workers limits (10 ms CPU free; "SSR typically 10–20 ms"): https://developers.cloudflare.com/workers/platform/limits/
  - Migrating from Pages to Workers: https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/
  - React Router on Workers: https://developers.cloudflare.com/workers/framework-guides/web-apps/react-router/
  - `nodejs_compat`: https://developers.cloudflare.com/workers/runtime-apis/nodejs/
  - Default cache behaviour: https://developers.cloudflare.com/cache/concepts/default-cache-behavior/
- Render:
  - Free instances (15-minute spin-down, about a minute to start, 750 hours per workspace): https://render.com/docs/free
- Repository:
  - `docs/architecture/{frontend,authentication,security,backend}.md`
  - `docs/production-readiness-audit.md` (REL-1, PERF-6, P0-3)
  - `production:docs/architecture/deployment.md`
  - `.claude/skills/automate-design/SKILL.md` (Stitch-first rule for new screens and assets)
