# Authentication and email

Email and password accounts with a verified address, rotating refresh sessions, password reset and
security emails. No paid auth service: the API (`modules/auth`, `modules/settings`, `src/email`)
does it all, and email goes out through Resend's free tier behind a replaceable provider. Related:
[security.md](security.md) (controls in one table), [backend.md §6](backend.md#6-authentication)
(guards and tokens), [frontend.md §4a](frontend.md#4a-authentication) (the web side),
[environment-variables.md](../development/environment-variables.md#email-and-passwords).

## 1. Flows

### Sign-up and verification

1. `POST /auth/register` (`name`, `email`, `password`, `acceptedTerms`) validates, checks the password
   against breaches, hashes it with argon2id and creates the user **unverified**. It emails a
   6-digit code and answers `202 { email, sent }`. **It doesn't sign in.**
   - A **verified** address gets the same answer; its owner is emailed "You already have an
     account" instead, so registration can't be used to find accounts.
   - An **unverified** address is taken over by the newest registration (name and password
     replaced): whoever can read the inbox wins, so nobody can hold an address they don't own.
   - `sent: false` only when the email couldn't be sent right now; the screen offers "Resend".
2. `/verify-email` on the web (the address is kept in this tab's session storage, so a refresh
   keeps the flow). `POST /auth/verify-email` (`email`, `otp`) checks the code, marks the address
   verified, **signs in** (cookie + access token, "keep me signed in") and sends the welcome email.
3. `POST /auth/resend-verification` (`email`) answers the same for any address; only an unverified
   account gets a new code, cooldown and hourly cap permitting.

### Signing in and sessions

- `POST /auth/login`: an unknown email and a wrong password give the same 401 and take the same
  time. The right password on an **unverified** address gives `403 EMAIL_NOT_VERIFIED` and sends a
  code (cooldown permitting); the web opens `/verify-email`. Nothing about the address is revealed
  before the password is right.
- A sign-in from a kind of device none of the account's current sessions is on (by `deviceName`,
  e.g. "Safari on iPhone") emails "New sign-in to your account". No IP risk scoring; with no other
  session there's nothing to compare, so no email.
- `POST /auth/refresh` rotates the refresh cookie. The previous token's hash is kept on the session
  (`previous_token_hash`); **if that token comes back, someone holds a copy and the session is
  deleted** (reuse detection). Tabs share one refresh through Web Locks, so the web never races
  itself.
- Signed out, the web sends any app page to `/login` and, once signed in, back to that page with
  its query and hash (a quick-add link's vehicle and category: [settings.md](settings.md) §3). The
  page waits in router state, never in the URL, and only a path on this site is followed
  (`router/return-to.ts`; anything else, such as `//host`, goes to the dashboard).
- `POST /auth/logout` ends this device's session. `POST /auth/logout-all` (signed in) ends every
  session, this one included. Settings also lists devices and signs one or all the others out.

### Forgotten password

1. `/forgot-password`: `POST /auth/forgot-password` (`email`) always answers `204`, at once (the
   email goes out in the background, so timing doesn't reveal an account). An account, verified or
   not, gets a link, cooldown and hourly cap permitting.
2. The link is `<APP_WEB_URL>/reset-password#token=…`. The token is after `#`, so it never reaches
   a server log or a `Referer`; the web reads it once and drops it from the address bar.
3. `POST /auth/reset-password` (`token`, `password`) checks the breach list, uses the token up,
   sets the password, marks the address verified (the link proved the inbox), revokes other open
   links, **deletes every session** and emails "Your password was changed". Dead links answer
   `LINK_EXPIRED` or `LINK_INVALID`, with their own screens.

### In Settings

- **Change password** (`POST /auth/password`): the current password, a new one that isn't the same
  and isn't breached. Other devices are signed out; a notice is emailed.
- **Change email**: `POST /users/me/email` (`email`, `currentPassword`) sends a code to the new
  address (`409` if it's taken, `400` if it's the current one, `429` for a different address within
  the cooldown). Nothing changes until `POST /users/me/email/confirm` (`otp`); then the old address
  is emailed that it was replaced. `PATCH /users/me` changes only the name.

## 2. Codes, links and limits

One table, `auth_codes`, holds every emailed secret: `purpose` `VERIFY_EMAIL`, `RESET_PASSWORD` or
`CHANGE_EMAIL` (with the new `email`). Only hashes are stored.

| Rule                | Verification and email-change codes                       | Reset links                         |
| ------------------- | --------------------------------------------------------- | ----------------------------------- |
| Secret              | 6 digits from `crypto.randomInt`                          | 256 random bits, base64url          |
| Stored as           | HMAC-SHA256 keyed with `JWT_ACCESS_SECRET` (`auth-code:`) | SHA-256                             |
| Lifetime            | 10 minutes                                                | 30 minutes                          |
| Use                 | Once; 5 wrong tries, then only a new code works           | Once                                |
| A new one           | Ends the open one of its kind                             | Ends the open one; a reset ends all |
| Sending             | One a minute, 5 an hour per account                       | One a minute, 3 an hour per account |
| Per IP (all routes) | 10 requests a minute (`CREDENTIALS_RATE_LIMIT`)           | the same                            |

The numbers live in `@automate/shared` (`VERIFICATION_CODE_MINUTES`, `RESEND_COOLDOWN_SECONDS`, …)
and `auth-codes.service.ts`. The per-account limits are in PostgreSQL, so they hold across API
instances; the per-IP ones are in memory per instance (fine on one Render instance; move the
throttler to Redis storage before running several).

Passwords: 10–128 characters, any characters (passphrases welcome), never trimmed. New passwords
(sign-up, change, reset) are checked against Have I Been Pwned's breach list: only the first 5
characters of the password's SHA-1 leave the server, the reply is padded, and a slow or failed check
lets the password through (`PASSWORD_BREACH_CHECK`, off in tests). Existing passwords keep working.

## 3. What each answer reveals

| Route                       | Unknown address                | Unverified account              | Verified account                        |
| --------------------------- | ------------------------------ | ------------------------------- | --------------------------------------- |
| `register`                  | `202 { sent: true }` + code    | the same (taken over) + code    | the same; owner gets "already have one" |
| `resend-verification`       | `202 { sent: true }`, no email | the same + code                 | the same, no email                      |
| `login`, wrong password     | 401, same message and time     | the same                        | the same                                |
| `login`, right password     | n/a                            | `403 EMAIL_NOT_VERIFIED` + code | signs in                                |
| `verify-email`, any failure | `CODE_INVALID`                 | the code's own error            | `CODE_INVALID`                          |
| `forgot-password`           | `204`, at once                 | `204` + link                    | `204` + link                            |

`sent: false` appears only when the email provider failed, which tells a caller little more than
that an email was attempted. Signed-in routes (Settings) may say an address is taken: they need the
password first.

## 4. API

| Route                                                                     | Auth   | Answer                     | Errors (besides validation and 429)                            |
| ------------------------------------------------------------------------- | ------ | -------------------------- | -------------------------------------------------------------- |
| `POST /auth/register`                                                     | public | `202 VerificationSent`     | 503 email not set up                                           |
| `POST /auth/verify-email`                                                 | public | `200 AuthSession` + cookie | 400 `CODE_INVALID` / `CODE_EXPIRED` / `CODE_ATTEMPTS_EXCEEDED` |
| `POST /auth/resend-verification`                                          | public | `202 VerificationSent`     | 503                                                            |
| `POST /auth/login`                                                        | public | `200 AuthSession` + cookie | 401, 403 `EMAIL_NOT_VERIFIED`                                  |
| `POST /auth/refresh`                                                      | cookie | `200 AuthSession` + cookie | 401 (cookie cleared)                                           |
| `POST /auth/logout`                                                       | cookie | `204`, cookie cleared      |                                                                |
| `POST /auth/logout-all`                                                   | bearer | `204`, cookie cleared      | 401                                                            |
| `POST /auth/forgot-password`                                              | public | `204`                      | 503                                                            |
| `POST /auth/reset-password`                                               | public | `204`                      | 400 `LINK_EXPIRED` / `LINK_INVALID`, breached password         |
| `GET /users/me`                                                           | bearer | `UserProfile`              |                                                                |
| `POST /auth/password`                                                     | bearer | `204`                      | 400 wrong / same / breached password                           |
| `POST /users/me/email`                                                    | bearer | `202 VerificationSent`     | 400, 409 taken, 429, 503                                       |
| `POST /users/me/email/confirm`                                            | bearer | `UserProfile`              | 400 code errors, 409                                           |
| `GET /auth/sessions`, `DELETE …/:id`, `POST /auth/sessions/revoke-others` | bearer | devices                    | [settings.md](settings.md)                                     |

Every cookie route refuses origins outside `FRONTEND_URL` (`TrustedOriginGuard`). Rate-limited
answers say "Too many attempts. Wait a minute and try again." (`RATE_LIMITED`). Error codes are in
[api-conventions.md §3](api-conventions.md).

## 5. Tokens and cookies

- **Access token:** HS256 JWT, 2 hours, `{ sub, sid }`, issuer `automate-api`, audience
  `automate-web`, signed with `JWT_ACCESS_SECRET`. Kept in memory by the web, never in storage.
  Every request also checks its session in the database, so revoking a session takes effect at
  once; that's why the lifetime isn't shorter (it would also sign iPhone users out more often while
  the web and API are on different sites).
- **Refresh token:** 256 random bits in the httpOnly cookie `automate_rt`, path `/api/v1/auth`,
  `Secure` in production, `SameSite` from `REFRESH_COOKIE_SAMESITE` (`lax` default; `none` when
  web and API are on different sites, as on Pages + Render). Stored only as a SHA-256 hash.
- **Sessions:** 30 days, sliding. Without "Keep me signed in" the cookie is a browser-session
  cookie, so it also ends with the browser. Only the user agent is kept, no IP address.
  `AuthSession.persistent` tells the web app which kind it has: only "Keep me signed in" sessions
  may open offline ([offline.md](offline.md) §2).
- **CSRF:** cookie routes check `Origin` against `FRONTEND_URL`; the cookie never goes to other
  API routes (path).

## 6. Email

- **Provider** (`src/email/email.provider.ts`): one method, `send({ to, subject, html, text })`.
  `ResendEmailProvider` calls Resend's REST API with `fetch` (no SDK);
  `LocalEmailProvider` writes each message to `EMAIL_LOCAL_DIR` as `<time>-<id>-<to>.html` (open it
  in a browser) and `.txt` (headers and plain text). Production refuses `local`; with no provider
  the API runs and sign-up, resend, reset and email change answer 503 "Email isn't set up".
- **`EmailService`** renders a template and hands it to the provider. A failure is logged (subject
  only, never the content: it holds codes and links) and reported as `false`; it never fails the
  request that triggered it. Sending is inline (no queue): registration waits for its code email,
  notices and the reset link go out in the background.
- **Templates** (`src/email/templates`): built from the Stitch designs "Email — Verification Code /
  Password Reset / Password Changed / Welcome". Tables and inline styles only, the Night dash dark
  colours, the mark as text (Gmail drops SVG), every value escaped, an HTML and a plain-text
  version of each.

| Email                   | Subject                                        | When                                 |
| ----------------------- | ---------------------------------------------- | ------------------------------------ |
| Verification code       | Verify your email to get started with AutoMate | Register, resend, unverified login   |
| Welcome                 | Welcome to AutoMate                            | Email verified                       |
| Already have an account | You already have an AutoMate account           | Registering a verified address       |
| Password reset          | Reset your AutoMate password                   | Forgot password                      |
| Password changed        | Your AutoMate password was changed             | Reset or change                      |
| New sign-in             | New sign-in to your AutoMate account           | Sign-in from a new kind of device    |
| Confirm new email       | Confirm your new email for AutoMate            | Settings → Change email              |
| Email changed           | Your AutoMate email was changed                | To the old address, after the change |

## 7. Setup

### Development

Nothing to set up: outside production `EMAIL_PROVIDER` defaults to `local`, so codes and links land
in `apps/api/.mail/` (git-ignored). Register in the web app, open the newest `.html` there, and
type the code. `pnpm db:seed:demo` reads the demo account's code from the same folder
(`DEMO_MAIL_DIR`). The API e2e tests read codes from a temporary outbox (`test/setup-env.ts`,
`test/support/accounts.ts`); the Playwright helpers read the API's outbox (`E2E_MAIL_DIR`).

To try real delivery locally, set the Resend variables below in `apps/api/.env`.

### Production: Resend

1. **Create an account** at [resend.com](https://resend.com). The free tier covers a small app
   (check the current monthly and daily limits).
2. **Add a domain you own** (Domains → Add domain). Use a subdomain such as `mail.example.in`, so
   the main domain's mail setup is untouched. `pages.dev` and `onrender.com` addresses can't be
   verified, and without a verified domain Resend only delivers to your own account's address.
3. **Add the DNS records** Resend lists for it at your DNS host: the DKIM `TXT` record, and the SPF
   `TXT` and `MX` records for the sending subdomain. A DMARC record (`_dmarc`, e.g.
   `v=DMARC1; p=none;`) is recommended. Wait until Resend shows the domain as verified.
4. **Create an API key** (API Keys) with **Sending access**, limited to that domain. Copy it once;
   it isn't shown again.
5. **Set the API's environment** (Render → Environment; the keys are in `render.yaml`):
   `EMAIL_PROVIDER=resend`, `RESEND_API_KEY=<key>`, `EMAIL_FROM_ADDRESS=no-reply@mail.example.in`,
   and optionally `EMAIL_FROM_NAME` (default AutoMate), `EMAIL_REPLY_TO` (a monitored inbox: the
   "email changed" notice tells people to reply) and `APP_WEB_URL` (defaults to the first
   `FRONTEND_URL`). Self-hosting: the same keys in the root `.env`.
6. **Deploy.** Startup fails with a message naming the variable if the key or sender is missing.
7. **Send a test:** register with your own address (or use "Forgot password?" on an existing
   account) and check the email arrives and the link opens `APP_WEB_URL`. Resend's dashboard (Logs)
   shows each send and any rejection; the API logs "Couldn't send an email" with Resend's reason.

Until this is done, production signs in existing accounts but can't create new ones or reset
passwords.

## 8. Tests

- API e2e: `test/auth.e2e-spec.ts` (registration, verification, wrong/expired/used codes, attempt
  limits, resend cooldown, enumeration, unverified login, new-device email, expired access token,
  rotation and reuse detection, logout, logout-all, CSRF, reset, expired and used links) and
  `test/settings.e2e-spec.ts` (change password, change email, devices).
- API unit: `auth-codes` behaviour through e2e; `pwned-passwords.service.spec.ts`,
  `templates.spec.ts`, `env.validation.spec.ts`, `all-exceptions.filter.spec.ts`.
- Web: `auth-pages.test.tsx` (every screen and state), `settings.test.tsx`,
  `password-strength.test.ts`; Playwright `e2e/smoke.spec.ts` signs up with a code.

## 9. Not built

Google, Apple or other sign-in, passkeys and MFA. The design leaves room: `auth_codes` takes new
purposes (an MFA email code), sessions are per device, and the login answer already has a
step-before-session (`EMAIL_NOT_VERIFIED`) a second factor could follow. Also not built: an email
queue with retries (sending is inline), Redis-backed rate limits for several API instances, and
account recovery when someone else changed the email (support replies to the notice).
