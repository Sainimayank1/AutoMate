# AutoMate — Car Ownership Assistant

Mobile-first app to manage vehicles, fuel, expenses, maintenance, documents, trips and total cost of ownership. Target market: India (INR, metric units, DD/MM/YYYY).

## Status

Phase 0 (infrastructure) is done, plus email/password auth with email verification, password reset and security emails through Resend (`docs/architecture/authentication.md`). **P0 modules in progress:** Garage (M2) and Fuel (M3) are built (including the station history: the fill-up map, station identification, station details, station analytics, and the privacy, limits and past-fill-up work; plan, the free-services rule and the authorization review in `docs/architecture/fuel-stations.md`, user guide in `docs/guides/fuel-stations.md`); Expenses (M4) is built (phases 1–8: core, Fuel link, Overview, recurring payments and the vehicle loan, budgets, ownership cost, insights, CSV import and the printable report; receipts are attachments; plan and money rules in `docs/architecture/expenses.md`). **Dashboard (M1) is built** (phases 1–8; rules, API and the integrations still pending from unbuilt modules in `docs/architecture/dashboard.md`). **Maintenance (M5) is built** (phases 1–9: schedules, records, history, parts, inspections, workshops, analytics, planner and templates; plan, schedule engine and pending integrations in `docs/architecture/maintenance.md`). **Documents (M6) is built** (storage, vault, upload and dashboard wiring, attachments on expenses and maintenance records, and the storage cleanup; design in `docs/architecture/documents.md`; reminders are delivered by Notifications). **Analytics (M8) is built** (fleet TCO page on the Expenses ownership figures; `docs/architecture/analytics.md`). **Settings (M11) is built** (profile and photo, preferences, reminder switches, password, devices, account deletion; an overview with search and ten category pages; `docs/architecture/settings.md`). **Backup & Export (M12) is built** (CSV exports, JSON/ZIP backup and restore through each module's create rules, direct vehicle transfer between accounts; `docs/architecture/backup.md`). **Notifications (M10) is built** (inbox raised from the records, read / snooze / dismiss, your own reminders (repeating), Web Push with quiet hours, the daily reminder email, the private calendar feed, the bell and dashboard wiring; `docs/architecture/notifications.md`). **Trips (M7) is built** (phases 1–10: recording, history, costs, maps and routes, planner, road trips, analytics, integrations, import/export and attachments; plan, rules and API in `docs/architecture/trips.md`). **Diagnostics (M13, OBD-II) is built** (phases 1–6: adapter connection over Web Bluetooth and Web Serial, the ELM327 session and reply parser, live data with the PID registry, the fault code scan with OBDex code titles in `packages/shared`, saved scans with history, comparison and the VIN check, and the integrations: repairs linked to codes from Maintenance, the dashboard item, the vehicle page and the health card; read-only, never clears codes; plan, decisions and platforms in `docs/architecture/diagnostics.md`). **Assistant (M9) is in progress** on `feat/rag-integration`: questions answered from the vehicle's owner's manual through the separate RAG service (streamed answers and a history per vehicle; off unless `RAG_API_URL` is set; manuals managed with `pnpm manuals:add|list|remove`; design in `docs/architecture/assistant.md`). **Vehicle sharing** is built on `feat/vehicle-sharing` (members, roles, invitations, authorship, activity and the ownership transfer; every vehicle route declares `@VehicleAccess`; `docs/architecture/vehicle-sharing.md`). **The MCP server** is built on `feat/mcp-server` (AI apps and scripts over Streamable HTTP, off unless `MCP_ENABLED`; tools run the REST controllers through `VehicleAccessGuard`, never services or Prisma directly; `docs/mcp/architecture.md`). **Offline support** is in progress behind `VITE_OFFLINE` (off by default): phases 1 (foundation: app shell, offline session), 2 (offline reads: kept queries per account, warm-up), 2b (offline filters for five lists, rules in `packages/shared`) 3 (API support for replayed writes: client-id creates, `If-Match` / 412, deleted-record ids / 410, the web build gate / 426) 4 (the on-device queue and sync engine) 5 (offline writes for fill-ups, expenses, service records, trips and costs, vehicles, document details and scan saves, with "Waiting to sync" and the sign-out dialog) 6 (reviewing conflicts and failed changes, and files that wait on the device) 7 (the header indicator, the Sync centre, "as of" lines and the iPhone install hint), 8 (storage limits, the web app's CSP, performance checks), 8b (offline reminders, schedules, inspections and inbox actions) and 9 (the offline regression, two-device and failure tests, user guide and deployment notes) are built, then every page's first view warmed up and every other record write saved offline too (budgets, recurring payments, loans, workshops, parts, plans, settings and the rest; only server-only actions need the connection); plan in `docs/offline-readiness-assessment.md`, design in `docs/architecture/offline.md`. Build one module at a time, in this order.

## Token-saving tools (maintainer setup; optional for contributors)

The maintainer uses these on every prompt. They are personal setup, not part of the repository: `.claude/settings.json` is git-ignored, and `.claude/settings.example.json` is the starting point to copy. Contributors without them follow the rest of this file as usual.

- **graphify** (code graph in `graphify-out/`): when the graph exists, look code up with `graphify query` / `explain` / `path` before any grep or file read. Rules are in the `## graphify` section below. With the example settings, a strict hook blocks the first raw code read per session until the graph has been queried. The graph sees code calls and imports only, so still grep for strings, test names and env vars.
- **ponytail** (Claude Code plugin, enabled in the example settings at level `full`): smallest complete change, short replies. Keep it on for project work when installed.
- **New machine:** `pipx install graphifyy`, then in the repo root run `graphify hook install` (rebuilds the graph after commits, checkouts and merges) and `graphify update .` (first build, ~5s, no API cost). husky owns `core.hooksPath` (`.husky/`, set by `pnpm install`); its post-commit/checkout/merge hooks call graphify's in `.git/hooks`, so install both. Claude Code offers the ponytail plugin when you trust the folder; otherwise `/plugin marketplace add DietrichGebert/ponytail` then `/plugin install ponytail@ponytail`.

## Source of truth

- `docs/MODULES.md` — what to build: the modules (M9, the assistant, answers from the owner's manual only), cross-module rules (§13), priority (§14). Read the relevant module before working on it.
- `docs/TECH_STACK.md` — how to build it: packages, folder structure (§11), DB rules (§3), hosting (§9).
- `docs/architecture/frontend.md` + `design-system.md` — web conventions: module registry, API/query/form patterns, tokens. Follow them in `apps/web`.
- **Look and feel: the Stitch project "AutoMate Design System Platform"**, applied through the `automate-design` skill; colour and type follow the Night dash theme in `docs/architecture/design-system.md`, not Stitch. With access to it (maintainers), build every screen from its Stitch design; if a flow needs a screen Stitch doesn't have, generate it in Stitch first, then build it. Without access (contributors), build from `design-system.md` and the skill's `references/`, reuse the closest existing screens, and mark new screens "to design" in the pull request.
- `docs/architecture/backend.md` + `database.md`, `api-conventions.md`, `security.md` — api conventions: module layout, Prisma/migrations, response envelope + error codes, auth/ownership rules. Follow them in `apps/api`.

## Stack (summary)

pnpm + Turborepo monorepo · TypeScript strict

- `apps/web`: React + Vite, shadcn/ui + Tailwind, TanStack Query, Zustand, React Hook Form + Zod, Axios, Recharts, TanStack Table
- `apps/api`: NestJS (REST, Swagger), Prisma + PostgreSQL, JWT + Passport, argon2, pino
- `packages/shared`: Zod schemas, types, enums, constants used by both apps
- Local: Docker Compose. Self-hosting: `docker-compose.prod.yml` (`docs/deployment/self-hosting.md`). CI in `.github/workflows/ci.yml`. Redis/BullMQ only when needed.
- **Branches:** `main` holds the app and the generic setup; contributors work against it. The maintainers' hosted setup (Cloudflare Pages, Render, Neon, R2: `render.yaml`, the Pages proxy in `functions/`, `docs/architecture/deployment.md`) lives only on `production`, which Render and Pages deploy. `production` takes `main` by a merge commit (never squash or rebase); never merge `production` into `main`.

## Build order (do not build everything at once)

- **P0:** Garage (M2) → Fuel (M3) → Expenses (M4) → Dashboard (M1)
- **P1:** Maintenance (M5), Documents (M6), Notifications (M10)
- **P2:** Analytics (M8), Trips (M7)
- **P3:** Settings (M11), Backup & Export (M12)

## Code rules

- Use an existing package before writing a utility or component; don't add a package you don't need.
- Use shadcn/ui primitives; never hand-roll buttons, modals, dropdowns, tabs, etc.
- Validation schemas live once in `packages/shared` and are reused by web and api.
- Business logic (mileage, costs, maintenance due) lives in api/shared, never in UI components. Backend numbers are authoritative.
- Web calls the API only through the central API layer + feature hooks.
- **Every list endpoint is paginated (mandatory).** Query `?page&pageSize` (default 20, max 100) via `paginationQuerySchema` extended per list; return `Paginated` (`Paginated.of` or `pageArgs` + `count`), which puts `{ page, pageSize, total, totalPages }` in the envelope's `meta`. Filters and search are query params applied before paging, never on the client. Web reads lists with `requestPage` (or `requestAllPages` for small sets the UI needs whole) and shows `<Pager>`. Rules: `docs/architecture/api-conventions.md` §2.
- API layering: Controller → Service → data access. No DB calls in controllers. Transactions for multi-record writes. A Prisma migration for every schema change.
- Config from validated env vars, never hardcoded.
- Money, fuel and other financial values use Decimal (DB) / decimal.js (code), never float.
- Tests required for calculations: mileage, expense aggregation, loan costs, maintenance intervals.
- **Dashboard integration:** when you build a module the dashboard is waiting for (Maintenance, Documents, Trips, Notifications, or Expenses recurring/EMI), wire it into the dashboard in the same change and update the table in `docs/architecture/dashboard.md` §6.

## Domain rules (every module)

- Every record belongs to a user, and to a vehicle where applicable. No cross-user access.
- Fuel/service/insurance/trip records that create expenses must link back to their origin — never duplicate money entries.
- Loan principal is not an ownership expense; only interest is.
- Odometer readings are a single, consistent history; flag readings that go backwards.
- Mileage only from reliable full-tank sequences; partial fills roll into the next full fill.
- Maintenance is due on time OR distance, whichever comes first.
- Keep data model offline-sync ready (client-generated IDs, updated-at timestamps).

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:

- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
