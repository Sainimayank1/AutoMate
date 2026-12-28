# AutoMate documentation

Start with the [project README](../README.md). This folder holds everything deeper.

## Using and running AutoMate

- [Fuel stations guide](guides/fuel-stations.md): the fill-up map, identifying stations, station pages and location privacy.
- [Vehicle sharing guide](guides/vehicle-sharing.md): inviting people, roles and transferring a vehicle.
- [Environment variables](development/environment-variables.md): every setting the API and web app read.
- [Database](development/database.md): migrations, seeding (including the demo data), resets and backups.
- [Troubleshooting](development/troubleshooting.md): common problems and fixes.
- [Self-hosting with Docker](deployment/self-hosting.md): one server, automatic HTTPS, updates and rollback.
- [Backup and restore](deployment/backup-and-restore.md): the backup script, restoring, checking a backup.
- Managed hosting: the maintainers' Cloudflare Pages, Render, Neon and R2 setup is kept on the `production` branch.

## Contributing

- [CONTRIBUTING.md](../CONTRIBUTING.md): setup, coding standards, checks, commits and pull requests.
- [Product spec](MODULES.md): what each module does, and the rules that cross modules.
- [Tech stack](TECH_STACK.md): packages, folder layout and infrastructure choices.

## Maintaining

- [Open-source maintainer guide](OPEN_SOURCE_MAINTAINER_GUIDE.md): repository settings, branch protection, security features.
- [Releasing](RELEASING.md): versioning, the changelog, tags and GitHub Releases.
- [Changelog](../CHANGELOG.md).

## Architecture

How the code is organised and why:

- [Backend](architecture/backend.md), [API conventions](architecture/api-conventions.md),
  [Database](architecture/database.md), [Security](architecture/security.md),
  [Authentication](architecture/authentication.md)
- [Frontend](architecture/frontend.md), [Design system](architecture/design-system.md),
  [Offline support](architecture/offline.md) (in progress; plan in [the assessment](offline-readiness-assessment.md))
- [Vehicle sharing](architecture/vehicle-sharing.md): roles, how access is checked, invitations and ownership transfer
- [MCP server](mcp/overview.md): connecting AI apps and scripts, permissions, tools and deployment
- Modules: [Dashboard](architecture/dashboard.md), [Fuel stations](architecture/fuel-stations.md),
  [Expenses](architecture/expenses.md),
  [Maintenance](architecture/maintenance.md), [Documents](architecture/documents.md),
  [Trips](architecture/trips.md), [Analytics](architecture/analytics.md),
  [Notifications](architecture/notifications.md), [Settings](architecture/settings.md),
  [Backup & Export](architecture/backup.md), [Diagnostics](architecture/diagnostics.md),
  [Assistant](architecture/assistant.md)
- Plans not built yet: [Translation](architecture/i18n.md)

## Audits and assessments

Read-only reviews of the code at a point in time; each records the commit it read.

- [Production-readiness audit](production-readiness-audit.md) (09/12/2026): findings, scores and the
  P0–P3 lists before a public launch.
- [Offline readiness assessment](offline-readiness-assessment.md) (10/12/2026): what offline use
  needs, module by module, and the outbox and cache design. Approved; phases 1–9 built behind
  `VITE_OFFLINE`.
- [SSR migration assessment](ssr-migration-assessment.md) (10/12/2026): why the signed-in app stays
  client-rendered, and prerendering the public pages instead. Awaiting review.

## Assets

`assets/` holds the logo and the README screenshots. Re-capture the screenshots from the demo data
with `pnpm db:seed:demo` and then `pnpm --filter @automate/web screenshots` (API and web app
running).
