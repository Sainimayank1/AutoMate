# Environment variables

AutoMate reads configuration from environment variables, validated at startup:

- **API** (`apps/api`): `src/config/env.validation.ts`. A missing or invalid value stops the API
  with a message naming the variable, never its value. Blank values (`KEY=`) count as unset.
- **Web app** (`apps/web`): `src/lib/env.ts`, at build time. Everything here ends up in the
  JavaScript bundle that browsers download, so **never put a secret in a `VITE_` variable**.

Templates: [`apps/api/.env.example`](../../apps/api/.env.example) and
[`apps/web/.env.example`](../../apps/web/.env.example) for development; copy them to `.env` in the
same folder. The Docker stack (`docker-compose.prod.yml`) instead reads a `.env` at the repository
root, from [`.env.example`](../../.env.example), and fills in the database URL, storage folder and
proxy settings itself ([self-hosting](../deployment/self-hosting.md)). `.env` files are
git-ignored; never commit one.

Generate secrets with `openssl rand -base64 48`.

## API (`apps/api/.env`)

### Core

| Variable       | Required | Default                      | Description                                                                                                                                                |
| -------------- | -------- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`     | no       | `development`                | `development`, `test` or `production`. Production turns on the stricter checks below.                                                                      |
| `PORT`         | no       | `3000`                       | HTTP port.                                                                                                                                                 |
| `API_PREFIX`   | no       | `api`                        | Path prefix: `/api/...`.                                                                                                                                   |
| `API_VERSION`  | no       | `v1`                         | Default version: `/api/v1/...`.                                                                                                                            |
| `DATABASE_URL` | **yes**  |                              | PostgreSQL URL, e.g. `postgresql://postgres:postgres@localhost:5432/automate` (the local Docker database). Hosted databases often need `?sslmode=require`. |
| `LOG_LEVEL`    | no       | `debug` (dev), `info` (prod) | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. Logs never include secrets or tokens.                                                      |

### Security and the web app

| Variable                  | Required | Default                 | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------- | -------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `JWT_ACCESS_SECRET`       | **yes**  |                         | Signs access tokens. At least 32 characters; random, and different per environment.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `FRONTEND_URL`            | no       | `http://localhost:5173` | Allowed browser origins (CORS), comma-separated. `*` is refused in production.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `REFRESH_COOKIE_SAMESITE` | no       | `lax`                   | SameSite of the refresh-token cookie: `lax`, `strict` or `none`. Use `none` (always Secure) only when the web app and API are on different sites. See [`docs/architecture/security.md`](../architecture/security.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `TRUST_PROXY`             | no       | `0`                     | Reverse-proxy hops in front of the API, so rate limits see the real client address (`1` behind one proxy).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `PROXY_SECRET`            | no       | —                       | Only with the Cloudflare Pages API proxy ([deployment](../architecture/deployment.md#2a-safari-and-the-api-proxy-optional)); the same value in Pages. Requests carrying it are rate-limited by the client address the proxy sends. Min 32 characters.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `SWAGGER_ENABLED`         | no       | on, except production   | API documentation at `/api/docs`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `MIN_WEB_CLIENT`          | no       | —                       | Oldest web build served, as an ISO time (`2026-12-10T00:00:00Z`). An older build gets 426 and is asked to reload. Set it to the time of a deploy that changes what a write means. Requests without `X-AutoMate-Client` are never refused.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `PERF_DASHBOARD_USER`     | no       | —                       | With `PERF_DASHBOARD_PASSWORD`, turns on express-performance-toolkit with every feature: the dashboard at `/api/ept` (response times, slow and failing routes, database queries per request, cache and compression, memory and CPU of this API process); gzip compression (the assistant's stream opts out); a 60-second cache for public GET responses (never signed-in requests or `/auth`); a ceiling of 600 requests a minute per IP across all routes; a public health check at `/api/ept-health` (database, memory, uptime); Prometheus text at `/api/ept/metrics` for a signed-in session; and log warnings when heap use, event-loop lag or p95 response time run high. Secret links (calendar feed, unsubscribe) bypass it. Both or neither; unset, none of it is installed. |
| `PERF_DASHBOARD_PASSWORD` | no       | —                       | The dashboard's password, at least 16 characters. Five wrong attempts lock an address out for 15 minutes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

### Files (documents, receipts, photos)

| Variable                   | Required                | Default                    | Description                                                                                                                                         |
| -------------------------- | ----------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `STORAGE_PROVIDER`         | no                      | `local` outside production | `local` (files on disk, served by the API), `r2` (Cloudflare R2) or `s3` (any S3-compatible bucket).                                                |
| `STORAGE_LOCAL_DIR`        | no                      | `.storage`                 | Folder for `local` files.                                                                                                                           |
| `STORAGE_LOCAL_PERSISTENT` | production with `local` | `false`                    | `true` declares `STORAGE_LOCAL_DIR` a persistent, backed-up volume. Production refuses `local` without it, because files would be lost on redeploy. |
| `STORAGE_PUBLIC_URL`       | no                      | `http://localhost:$PORT`   | The API's own address as browsers reach it, for `local` upload and download links.                                                                  |
| `STORAGE_BUCKET`           | with `r2`/`s3`          |                            | Bucket name.                                                                                                                                        |
| `STORAGE_REGION`           | with `r2`/`s3`          |                            | Region (`auto` for R2).                                                                                                                             |
| `STORAGE_ACCESS_KEY`       | with `r2`/`s3`          |                            | Access key with read and write on that bucket only.                                                                                                 |
| `STORAGE_SECRET_KEY`       | with `r2`/`s3`          |                            | Its secret.                                                                                                                                         |
| `STORAGE_ENDPOINT`         | with `r2`/`s3`          |                            | The bucket's S3 endpoint, e.g. `https://<account-id>.r2.cloudflarestorage.com`.                                                                     |

Without any working storage, the app runs and uploads answer "storage isn't set up".

### Maps and places (optional)

| Variable             | Required | Default                                       | Description                                                                                                                                                                                                                                                          |
| -------------------- | -------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GEOCODER_URL`       | no       | `https://nominatim.openstreetmap.org/reverse` | A Nominatim-compatible `/reverse` endpoint, for the fuel form's location and trip place search. The public server allows about 1 request a second: use a keyed provider (e.g. LocationIQ) in production.                                                             |
| `GEOCODER_API_KEY`   | no       |                                               | Sent as `key` when set.                                                                                                                                                                                                                                              |
| `ROUTER_URL`         | no       | `https://router.project-osrm.org`             | An OSRM-compatible routing server for trip routes. The public demo is for development only.                                                                                                                                                                          |
| `STATION_SEARCH_URL` | no       | `https://overpass-api.de/api/interpreter`     | An Overpass API endpoint, for finding fuel stations near a fill-up (only when the user taps "Search OpenStreetMap"; 10 searches a minute per client). The public instance is for development and light use; self-host Overpass (free, open source) for real traffic. |

### Assistant (optional)

The assistant (M9) answers questions from owner's manuals through a separate RAG service ([assistant.md](../architecture/assistant.md)). Without `RAG_API_URL` it is off and the rest of the app works.

| Variable                 | Required | Default   | Description                                                                                                                      |
| ------------------------ | -------- | --------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `RAG_API_URL`            | no       | none      | The RAG service, without a path (e.g. `http://localhost:3300`). Use https unless it runs on the same machine or private network. |
| `RAG_API_KEY`            | no       | none      | A RAG app key with the `query` scope, sent as `x-api-key`. Server-side only; none for a RAG service in local mode.               |
| `RAG_MANUALS_COLLECTION` | no       | `manuals` | The RAG collection that holds the manuals.                                                                                       |
| `RAG_TIMEOUT_MS`         | no       | `120000`  | How long an answer may take (1 s to 10 min). An LLM on a CPU can take minutes.                                                   |
| `RAG_INGEST_KEY`         | script   | none      | Only for `pnpm manuals:add` and `manuals:remove`: a RAG key with `collections:write` and `documents:write`. Not read by the API. |

### Web Push and scheduled jobs (optional)

| Variable                 | Required          | Description                                                                                                                                                                                              |
| ------------------------ | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUSH_VAPID_PUBLIC_KEY`  | all three or none | Web Push key pair: `npx web-push generate-vapid-keys`. Without them, push is off and the in-app inbox still works.                                                                                       |
| `PUSH_VAPID_PRIVATE_KEY` | all three or none |                                                                                                                                                                                                          |
| `PUSH_CONTACT`           | all three or none | `mailto:` or `https://` contact for push services.                                                                                                                                                       |
| `DISPATCH_SECRET`        | no                | 32+ characters. Protects `POST /api/v1/internal/notifications/dispatch`, called by `.github/workflows/notify.yml` (repository secrets `APP_API_URL` and `DISPATCH_SECRET`, the same names as in Render). |

### MCP server

AI apps and scripts using AutoMate: [deployment](../mcp/deployment.md).

| Variable                 | Default | Description                                                                           |
| ------------------------ | ------- | ------------------------------------------------------------------------------------- |
| `MCP_ENABLED`            | `false` | Turns the MCP server on. In production `APP_API_URL` must then be an `https` address. |
| `MCP_REQUEST_TIMEOUT_MS` | `30000` | How long a tool call may take (1000 to 120000).                                       |

### Email and passwords

Sign-up sends a verification code and password reset sends a link, so production needs a real
email provider. Setup: [authentication.md §7](../architecture/authentication.md#7-setup).

| Variable                | Required      | Default                    | Description                                                                                                                                           |
| ----------------------- | ------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EMAIL_PROVIDER`        | for sign-up   | `local` outside production | `resend` (Resend's API) or `local` (writes each message to `EMAIL_LOCAL_DIR`; refused in production). Unset in production: sign-up and reset are off. |
| `RESEND_API_KEY`        | with `resend` |                            | A Resend API key with sending access only. Secret.                                                                                                    |
| `EMAIL_FROM_ADDRESS`    | with `resend` |                            | The sender, on a domain verified in Resend (e.g. `no-reply@mail.example.in`).                                                                         |
| `EMAIL_FROM_NAME`       | no            | `AutoMate`                 | The sender's display name.                                                                                                                            |
| `EMAIL_REPLY_TO`        | no            |                            | Where replies go (e.g. a support inbox).                                                                                                              |
| `EMAIL_LOCAL_DIR`       | no            | `.mail`                    | Folder for `local` emails (git-ignored). Open the `.html` file to read a message.                                                                     |
| `APP_WEB_URL`           | no            | the first `FRONTEND_URL`   | The web app's address used in email links (password reset, "Open AutoMate").                                                                          |
| `PASSWORD_BREACH_CHECK` | no            | on, except `NODE_ENV=test` | Refuse new passwords found in Have I Been Pwned's breach list. Only the first 5 SHA-1 characters leave the server; if the service is down, allowed.   |

### Redis (optional)

| Variable        | Default     | Description                                                            |
| --------------- | ----------- | ---------------------------------------------------------------------- |
| `REDIS_ENABLED` | `false`     | When `true`, `/health` also checks Redis. Nothing else uses Redis yet. |
| `REDIS_HOST`    | `localhost` |                                                                        |
| `REDIS_PORT`    | `6379`      |                                                                        |

### Production checks

With `NODE_ENV=production` the API refuses to start when `FRONTEND_URL` contains `*`, or when
`STORAGE_PROVIDER=local` without `STORAGE_LOCAL_PERSISTENT=true`, or when `EMAIL_PROVIDER=local`. It also turns Swagger off and
logs at `info` unless told otherwise.

## Web app (`apps/web/.env`)

| Variable             | Required | Description                                                                                                                                                                                                                                                              |
| -------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `VITE_API_BASE_URL`  | **yes**  | The API's base URL including the version, e.g. `http://localhost:3000/api/v1`.                                                                                                                                                                                           |
| `VITE_MAP_TILE_URL`  | no       | Map tiles (`{z}/{x}/{y}`) for the fuel station maps and trip routes. Unset uses OpenStreetMap's server, which is for light use only: point production at a self-hosted or free-tier tile server.                                                                         |
| `VITE_OFFLINE`       | no       | `true` turns on offline support ([offline.md](../architecture/offline.md)): a "Keep me signed in" session opens without a connection, and changes wait on the device until the API answers. Build time; off by default. Self-hosting passes it to the web image's build. |
| `VITE_OPERATOR_NAME` | no       | Who runs this server, named on `/terms` and `/privacy`. Public. Set it before other people sign up.                                                                                                                                                                      |
| `VITE_CONTACT_EMAIL` | no       | Where privacy questions and complaints go, shown on the same pages. Public. Unset, they only say to contact whoever gave access.                                                                                                                                         |

These are read when the app is built (`pnpm dev` or `pnpm build`); change them, then rebuild.

## Tests and scripts

| Variable            | Used by                 | Description                                                                                |
| ------------------- | ----------------------- | ------------------------------------------------------------------------------------------ |
| `E2E_BASE_URL`      | Playwright (`apps/web`) | Web app to test; when set, Playwright doesn't start the dev servers.                       |
| `E2E_API_URL`       | Playwright helpers      | API the browser tests set data up through (default `http://localhost:3000/api/v1`).        |
| `DEMO_API_URL`      | `pnpm db:seed:demo`     | API to seed (default `http://localhost:3000/api/v1`).                                      |
| `DEMO_ALLOW_REMOTE` | `pnpm db:seed:demo`     | `true` allows seeding an API that isn't on this machine. Never do this against production. |

The API's own tests set their variables in `apps/api/test/setup-env.ts` and need only
`DATABASE_URL` pointing at a database you don't mind being written to.
