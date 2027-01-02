# Changelog

All notable changes to AutoMate are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html) (see [docs/RELEASING.md](docs/RELEASING.md)).

## [Unreleased]

### Upgrade notes

- Two new optional web build settings, `VITE_OPERATOR_NAME` and `VITE_CONTACT_EMAIL`, name who runs
  the server on the Terms and Privacy pages. Set both before other people sign up, then rebuild.

### Added

- Terms of Service (`/terms`) and Privacy Policy (`/privacy`), linked from sign-up and Settings.

### Fixed

- The chosen option shows clearly in switches such as Upcoming / History.
- Tab rows no longer move up and down on phones.
- Changing the theme while signed out no longer shows an error.

## [0.4.0] - 2027-01-02

AI apps can manage loans, budgets, upkeep, trip plans and reminders.

### Upgrade notes

- No new migrations or settings are required.
- Apps already connected don't get the new permissions: connect them again to use the new tools.

### Added

- **More MCP tools:** read, add, change and delete loans, EMIs and extra payments, recurring payments,
  budgets, service schedules, inspections, parts, workshops, trip plans and reminders. Every delete
  asks a person first. See [docs/mcp/available-tools.md](docs/mcp/available-tools.md).

### Fixed

- Updating one field of a recurring payment or a budget through the API no longer resets the others
  (reminder, period and alert).

## [0.3.0] - 2027-01-02

Track extra loan payments and see what they save.

### Upgrade notes

- Back up the database before updating. The migration `20270102060000_add_loan_prepayments` is applied
  automatically before the new API starts. It only adds a table and columns with defaults.
- No new settings are required.

### Added

- **Extra loan payments:** record extra principal on its own or with an EMI, plan a monthly extra, and
  choose whether your lender ends the loan sooner or lowers the EMI.
- **The loan page** shows your loan beside its original plan: interest saved so far and projected, four
  charts, the payment history, and a What if tab that saves nothing.
- **Match your bank:** enter the outstanding balance from a statement and the plan carries on from it.

### Changed

- A skipped loan EMI now stays owed, and an EMI whose expense was edited counts at its real amount.
- An extra payment made before the first EMI now ends the loan sooner instead of lowering the EMI,
  unless the loan is set to lower it.

### Fixed

- Updating one field of a loan through the API no longer resets its interest method and reminder.

## [0.2.0] - 2026-12-28

AI apps can use AutoMate, with permissions you choose.

### Upgrade notes

- Back up the database before updating. The migration `20261228051229_add_mcp_connections` is applied
  automatically before the new API starts. It only adds tables.
- No new settings are required. The MCP server stays off until `MCP_ENABLED=true`, which in production
  also needs a public `https` address (`PUBLIC_URL` with Docker, otherwise `APP_API_URL`).
- With your own reverse proxy and MCP on, also send `/.well-known/oauth-*` to the API. The bundled
  Caddyfile does.

### Added

- **MCP server** (off by default): AI apps such as Claude, and your own scripts, can use your vehicles
  and records within your role on each vehicle. Deleting, sharing and offering a vehicle to a new owner
  ask a person first. See [docs/mcp/overview.md](docs/mcp/overview.md).
- **Settings → Connected apps:** what has access, with which permissions and when it was last used;
  remove it, or create an expiring credential for a script.

### Security

- Resetting a forgotten password also disconnects every connected app.

## [0.1.0] - 2026-12-25

The first tagged release.

### Upgrade notes

For anyone already running AutoMate from `main`:

- Back up the database before updating. This version adds the vehicle sharing migration
  (`20261225061627_add_vehicle_sharing`), which is applied automatically before the new API starts.
  It only adds tables and columns, and marks each existing record as added by its owner.
- No new settings are required.

### Added

- **Garage:** vehicles with a guided setup, an active vehicle, archive and restore, and transfer of a
  vehicle with all its records to another account.
- **Vehicle sharing:** invite people to a vehicle as co-owner, admin, driver or viewer, see who added
  what, and keep access after transferring it. A transfer now keeps the vehicle's id, records and
  authors.
- **Fuel:** fill-up log with mileage from full-tank sequences, trends and cost per km; a map of
  fill-up locations, identifying the petrol pump behind a fill-up (your own stations or an
  OpenStreetMap search), a ranking of your stations with a page each (spend by month, visits,
  mileage), and a setting to stop recording fill-up locations.
- **Expenses:** categories (system and custom), refunds, splitting across vehicles, receipts,
  recurring payments, loans with EMIs and rate changes, budgets, total cost of ownership, insights,
  CSV import and export, and a printable report.
- **Maintenance:** schedules by distance and/or time, service and repair records with a linked
  expense, service history, tracked parts, inspections, workshops, analytics, and a planner with
  estimates and generic templates.
- **Documents:** a vault for vehicle and personal documents with private file storage, thumbnails and
  expiry reminders.
- **Trips:** trips by odometer or distance, costs, linked fill-ups, routes on a map, a planner, road
  trips, analytics, photos, and CSV import and export.
- **Dashboard and Analytics:** an overview of what needs attention and what it costs, and total cost
  of ownership across vehicles.
- **Notifications:** an inbox raised from records, snooze and dismiss, repeating reminders,
  per-category timing, renewal actions, optional Web Push with quiet hours, an opt-in daily
  reminder email and a private calendar feed.
- **Diagnostics:** OBD-II live data and fault codes through Bluetooth or USB adapters, saved scans
  with comparison, and repairs linked to codes in Maintenance. Read-only.
- **Accounts:** email verification with a 6-digit code, password reset by email and security
  notices.
- **Settings and Backup & Export:** profile, preferences, password, devices and account deletion;
  quick-add links that open a new-record form from a Siri Shortcut or Home Screen icon;
  CSV exports and a full ZIP backup that restores into any account.
- **Self-hosting:** Docker images, a production Docker Compose stack with Caddy and automatic HTTPS,
  a backup script, and guides for installing, updating, rolling back, backing up and restoring.
- **Project:** AGPL-3.0 licence, contribution guidelines, code of conduct, security and support
  policies, issue and pull request templates, a synthetic demo dataset, and CI with unit,
  end-to-end, browser, Docker and security checks.
- **Performance dashboard:** express-performance-toolkit with every feature on. At `/api/ept`: response
  times, slow and failing routes, database queries per request, memory and CPU. It also adds response
  compression, a short cache for public GET responses, a ceiling of 600 requests a minute per IP, a
  health check at `/api/ept-health` and alerts in the log. Off unless `PERF_DASHBOARD_USER` and
  `PERF_DASHBOARD_PASSWORD` are set, with its own sign-in.
