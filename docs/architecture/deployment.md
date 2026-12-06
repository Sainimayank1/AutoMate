# Deployment

This guide covers managed hosting. To run everything on one server of your own instead, see
[self-hosting with Docker](../deployment/self-hosting.md).

Free tiers first ([TECH_STACK.md §9](../TECH_STACK.md#9-infrastructure--keep-it-free-initially)): the web app on **Cloudflare Pages**, the API on **Render**, PostgreSQL on **Neon**, files on **Cloudflare R2**, checks on **GitHub Actions**. The repository holds the configuration (`render.yaml`, `apps/web/public/_redirects` and `_headers`, `.github/workflows/`); accounts, projects and secrets are created by the owner in each dashboard, never committed.

## 1. Order

1. **Neon** (database): create a project in the Singapore region (closest to India on the free tier). Copy the **pooled** connection string and make sure it ends with `?sslmode=require`.
2. **Cloudflare R2** (files): create a bucket (e.g. `automate-files`), then an R2 API token with Object Read & Write on that bucket only. Note the account's S3 endpoint (`https://<account-id>.r2.cloudflarestorage.com`), the access key and the secret. Add this CORS policy to the bucket so the browser can upload and read straight from storage (replace the origin once Pages has given you one):

   ```json
   [
     {
       "AllowedOrigins": ["https://automate.pages.dev"],
       "AllowedMethods": ["PUT", "GET", "HEAD"],
       "AllowedHeaders": ["content-type"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

3. **Render** (API): New → Blueprint → this repository. Render reads `render.yaml` and asks for the `sync: false` values: `DATABASE_URL` (Neon), `FRONTEND_URL` (the Pages origin, e.g. `https://automate.pages.dev`; comma-separate several), and the four `STORAGE_*` values from R2. `JWT_ACCESS_SECRET` is generated. The first deploy builds, runs `prisma migrate deploy` and the reference-data seed, and serves `GET /api/v1/health`. Note the service URL (`https://automate-api.onrender.com`).
4. **Cloudflare Pages** (web): connect the repository with
   - build command: `corepack enable && pnpm install --frozen-lockfile && pnpm --filter "@automate/web..." build` (the `...` builds `packages/shared` first)
   - build output directory: `apps/web/dist`
   - environment variables: `NODE_VERSION=24`, `VITE_API_BASE_URL=https://automate-api.onrender.com/api/v1` (and optionally `VITE_MAP_TILE_URL`, see `apps/web/.env.example`).
     `_redirects` sends every path to `index.html` (client routing); `_headers` adds security headers and long caching for fingerprinted assets.
5. Put the final Pages origin in Render's `FRONTEND_URL` (Environment; a value left empty in the Blueprint isn't created, so add it) and in the R2 CORS policy, then save; the API redeploys. Do the same after a custom domain.

## 2. How the pieces fit

- **Cookies across sites.** The web app and the API are on different sites, so the refresh cookie is `SameSite=None; Secure` (`REFRESH_COOKIE_SAMESITE=none` in `render.yaml`); the access token stays in memory. CORS allows only `FRONTEND_URL`, with credentials. Safari and the other iPhone browsers block third-party cookies, so there the session doesn't survive a reload. Two fixes: serve both from one site with a custom domain (`app.example.in` + `api.example.in`, with `REFRESH_COOKIE_SAMESITE=lax`), or, without a domain, turn on the API proxy (§2a).
- **Migrations and the seed** run on every API start (`prisma migrate deploy`, then `prisma db seed` for the system expense categories that linked expenses need; both are idempotent) because the free plan has no pre-deploy step. Prisma's migration lock is off (`PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK`): through Neon's pooled connection it can stay held and time out the next deploy (P1002), and only one instance migrates at a time. A migration that fails stops the start, and Render keeps the previous deploy serving.
- **Cold starts.** Free Render services sleep after 15 minutes without requests; the first request after that takes up to a minute. The web app's requests simply wait, or turn on the keep-awake ping (§2b).
- **Files** never pass through the API: it signs short-lived R2 links (upload and download) and checks each upload's size and magic bytes on confirm. Production refuses local storage (env validation) unless `STORAGE_LOCAL_PERSISTENT=true` declares `STORAGE_LOCAL_DIR` a persistent, backed-up volume (a self-hosted server; Render's disk is not one). Without either, uploads answer 503 while the rest works.
- **Place search and fill-up addresses** go through `GEOCODER_URL`, by default OpenStreetMap's public Nominatim server, which needs no key but allows about one request a second and refuses busy callers. On Render that limit is shared with every other app behind the same outgoing address, so searches fail now and then (the planner says "Couldn't search places right now"; the API logs `Place search failed with HTTP 429` / `403` / `TimeoutError`). For production, set `GEOCODER_URL` and `GEOCODER_API_KEY` in Render to a keyed Nominatim-compatible provider, e.g. LocationIQ (`https://us1.locationiq.com/v1/reverse`; place search uses its `/search` beside it).
- **Secrets** live in Render (API) and, for scheduled jobs, in GitHub Actions secrets. `.env` files are local only and git-ignored.

## 2a. Safari and the API proxy (optional)

`functions/api/[[path]].ts` is a Cloudflare Pages Function that forwards `/api/*` on the Pages origin to the API. The browser then sees one site, so the refresh cookie is first-party and iPhone browsers keep the session. It does nothing until `API_ORIGIN` is set, so deployments that don't turn it on are unchanged; Docker self-hosting already serves both from one origin through Caddy.

1. Generate a secret (`openssl rand -base64 48`) and add it in Render as `PROXY_SECRET`. The API then rate-limits proxied requests by the client address the proxy sends, instead of by Cloudflare's address; requests without the secret are unaffected.
2. In Pages → Settings → Variables and secrets (Production) add `API_ORIGIN=https://automate-api.onrender.com` (no path) and `PROXY_SECRET` (the same value, as a secret).
3. Change Pages' `VITE_API_BASE_URL` to `/api/v1` and redeploy. Everyone signs in once more; after that the session survives reloads in Safari.

Leave `FRONTEND_URL`, `REFRESH_COOKIE_SAMESITE` and the R2 CORS policy as they are. Proxied requests count towards the Cloudflare Workers free plan (100,000 a day). Links that leave the app (the calendar feed, email unsubscribe) keep working on either address.

## 2b. Keeping the API awake (optional)

`.github/workflows/keep-awake.yml` calls `GET /api/v1/health/live` every 5 minutes so the free Render service never reaches 15 idle minutes. It is off until you turn it on, so other deployments are unchanged.

1. Add the Actions secret `APP_API_URL` (`https://automate-api.onrender.com`, no path; push notifications use the same one, §5).
2. Add the Actions variable `KEEP_API_AWAKE` = `true` (Settings → Secrets and variables → Actions → Variables). Run the workflow once by hand (Actions → Keep the API awake → Run workflow) to check it.

What it costs and where it falls short:

- **Render hours:** an always-on service uses about 744 of the workspace's 750 free hours a month. A second free service in the same workspace runs both out, and Render then suspends them until the month ends.
- **Neon** still sleeps: `/health/live` doesn't query the database (`/health` does), and idle connections don't keep Neon awake. The first database request after a quiet spell takes a second or so.
- **GitHub** delays scheduled runs at busy times and sometimes skips one, so the API can still fall asleep now and then. Actions minutes are free for public repositories only; in a private one this uses about 8,600 minutes a month, so use a free uptime monitor (UptimeRobot, cron-job.org) on the same URL instead. GitHub turns scheduled workflows off after 60 days without activity in the repository; turn it back on in the Actions tab.

## 3. Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and every pull request: install (frozen lockfile), Prisma client, format check, lint, type check, API unit tests, migrations into a throwaway Postgres 17 service, API e2e tests, web tests and the production builds. A second job, `browser`, builds both apps, starts the API and a web preview against their own Postgres, and runs the Playwright tests (`apps/web/e2e`, desktop and phone) in Chromium; the report is uploaded when it fails. Render and Pages deploy from `main` on their own; keep `main` green.

**Locally:** `pnpm test:e2e:web` runs the Playwright tests against the dev servers (it starts `pnpm dev` / `pnpm dev:api` when they aren't running) in your installed Google Chrome, so no browser download is needed. **Pre-commit:** husky runs lint-staged (`package.json`): Prettier on staged files, ESLint `--fix` on staged web and API TypeScript. `pnpm install` sets it up (`prepare`); the post-commit, post-checkout and post-merge hooks in `.husky/` hand over to graphify's hooks in `.git/hooks`.

## 4. Email (needed for sign-up)

New accounts verify their email with a code, and password reset sends a link, so production needs a sending domain. Follow [authentication.md §7](authentication.md#production-resend): create a Resend account, verify a domain you own (a subdomain like `mail.example.in`), create a sending key, then set `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS` and `EMAIL_REPLY_TO` in Render (the keys are in `render.yaml`). Until then the API runs and existing accounts sign in, but sign-up and password reset answer "Email isn't set up".

## 5. Push notifications (optional)

1. Generate a key pair once: `npx web-push generate-vapid-keys`. In Render set `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_PRIVATE_KEY` and `PUSH_CONTACT` (a `mailto:` address push services may use), plus `DISPATCH_SECRET` (`openssl rand -base64 48`).
2. In the GitHub repository's Actions secrets add `APP_API_URL` (`https://automate-api.onrender.com`) and `DISPATCH_SECRET` (the same secret). `.github/workflows/notify.yml` then calls `POST /api/v1/internal/notifications/dispatch` every hour at :31 UTC; without the secrets it does nothing. The same call sends the daily reminder emails (§4 needed), so set these up for email even without push. GitHub can delay scheduled runs and occasionally skips one; the email goes with the next run that day.
3. Users turn on "Push to this device" in Settings → Reminders & alerts. On iPhone, Web Push works for the app added to the home screen (Safari 16.4+), which the web manifest allows.

## 5a. Reminder emails and the calendar feed

- **Reminder emails** need §4 (a verified Resend domain: Resend sets up SPF and DKIM; add a DMARC record such as `v=DMARC1; p=none;` on the domain) and the hourly job (§5, step 2). Set `APP_API_URL` in Render to the API's own https address (`https://automate-api.onrender.com`, no path) so the emails carry the one-click unsubscribe header; without it they only have the unsubscribe link. After the first real email, open it in Gmail → Show original: DKIM should pass, and Gmail shows "Unsubscribe" next to the sender. One email per user per day: check that Resend's daily limit covers the users who turn it on.
- **Calendar feed:** nothing to set up; the link is the API's public address. Calendar apps fetch it from their own servers and may time out while a free Render instance wakes (up to a minute); they try again later. An always-on instance makes it reliable.

## 6. Before going live

- Verify the free-tier limits of each service (they change), Resend's included.
- Send yourself a sign-up code and a reset link from production (§4).
- Set up a custom domain on Pages, then update `FRONTEND_URL` and the R2 CORS origin.
- Swagger is off in production unless `SWAGGER_ENABLED=true`.
- Recommended next: Sentry for errors and uptime monitoring on `/api/v1/health`.
