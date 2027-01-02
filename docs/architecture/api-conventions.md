# API conventions

The contract between `apps/api` (producer) and `apps/web` (consumer). The types live in `packages/shared/src/api/response.ts`; import them, don't redeclare them.

## 1. URLs and versioning

- Base: `/{API_PREFIX}/v{n}`, which is `/api/v1` by default. Nest URI versioning, default version `1`.
- Resources are plural nouns in kebab-case: `/api/v1/vehicles`, `/api/v1/vehicles/:vehicleId/fuel-entries`.
- Nest vehicle-owned resources under the vehicle when the vehicle is required context. Use a top-level route with a `?vehicleId=` filter for cross-vehicle views (dashboard, analytics).
- A breaking change to a route ships as `@Version("2")` alongside v1. Remove v1 only after the web stops using it.
- JSON only (`Content-Type: application/json`). Bodies are capped at 100 kB; files never pass through the API (see [backend.md §11](backend.md#11-file-storage-strategy)).
- Field names are `camelCase`. Dates are ISO 8601: `"2026-11-27"` for calendar dates, full UTC timestamps for instants. The web formats them as DD/MM/YYYY.
- Money and decimal quantities are serialised as **strings** (`"1499.50"`) so no precision is lost; the web formats them for display.

## 2. Success responses

Every JSON 2xx response is wrapped by `ResponseEnvelopeInterceptor`. Controllers just return the data.

```json
{
  "success": true,
  "message": "Request completed successfully",
  "data": { "id": "..." },
  "meta": null
}
```

- `data` is the resource, an array of resources, or `null`.
- `meta` is `null`, except on list endpoints (below).

**Pagination (mandatory for every list endpoint).** A route that returns a collection never returns it whole:

- Query: `?page=1&pageSize=20`. `page` starts at 1; `pageSize` defaults to 20 and is capped at 100 (`PAGE_SIZE_MAX`). Out-of-range values are a 400 `VALIDATION_ERROR`. A page past the end is an empty `data` with the real `meta`, not an error.
- Response: `data` is the page (an array) and `meta` is `{ page, pageSize, total, totalPages }` (`PageMeta`).
- Filters, search and sort order are query params the API applies **before** paging (e.g. `GET /vehicles/:id/fuel-entries?tank=partial&search=shell`). The client never filters a page.
- Text search uses Prisma `contains` with `mode: "insensitive"` on `literal(search)` (`common/search.ts`), so `%` and `_` are matched as typed, not as wildcards.
- The filters and order of fuel entries, expenses, service records, trips and documents also live in `@automate/shared` (`common/list-filters.ts`), which the web uses offline ([offline.md](offline.md) §5). Change both together; `test/list-filters.e2e-spec.ts` fails when they differ.
- Order must be stable (add `id` as the last sort key) so items don't move between pages.
- API: extend `paginationQuerySchema` (`@automate/shared`) for the route's query DTO; return `Paginated` from `@/common/pagination/paginated`, either `Paginated.of(all, query)` for a list computed in memory or `pageArgs(query)` plus a `count` in one `$transaction`. `ResponseEnvelopeInterceptor` turns it into `data` + `meta`. Document it with `@ApiEnvelopeResponse(ItemSchema, { paginated: true })`.
- Web: `requestPage<T>()` returns `{ items, meta }`; `requestAllPages<T>()` walks every page for small sets the UI needs whole (the vehicle switcher). Show `<Pager>`; give `DataTable` one page with `paginate={false}`.

Paginated today: `GET /vehicles`, `GET /vehicles/:vehicleId/fuel-entries`, `GET /expenses`, `GET /expense-categories`.

- **Not wrapped:** `204 No Content` (use `@HttpCode(204)` for deletes) and file streams (`StreamableFile`), so downloads and HTTP semantics stay standard.

## 3. Error responses

Every error goes through `AllExceptionsFilter`:

```json
{
  "success": false,
  "message": "Validation failed",
  "error": {
    "code": "VALIDATION_ERROR",
    "details": [{ "field": "odometer", "message": "Too small: expected number to be >0" }],
    "requestId": "6f1c2b0e-..."
  }
}
```

| HTTP | `error.code`          | When                                                                                                                      |
| ---- | --------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 400  | `VALIDATION_ERROR`    | Body, query or params failed the Zod schema. `details` is `FieldError[]` (`field` is a dot path such as `items.0.amount`) |
| 400  | `BAD_REQUEST`         | Malformed JSON, or another client error with no more specific code                                                        |
| 401  | `UNAUTHORIZED`        | Missing, invalid or expired access token                                                                                  |
| 403  | `FORBIDDEN`           | Authenticated but not allowed                                                                                             |
| 404  | `NOT_FOUND`           | Unknown route, or the resource doesn't exist **or belongs to another user** (never reveal existence)                      |
| 409  | `CONFLICT`            | Unique constraint (e.g. duplicate registration number) or a state conflict                                                |
| 413  | `PAYLOAD_TOO_LARGE`   | Body over the limit                                                                                                       |
| 429  | `RATE_LIMITED`        | Rate limit exceeded. The message is always "Too many attempts. Wait a minute and try again."                              |
| 503  | `SERVICE_UNAVAILABLE` | A required dependency is down (health)                                                                                    |
| 500  | `INTERNAL_ERROR`      | Anything unexpected. The message is always the generic "Internal server error"                                            |

Auth adds specific codes, set by passing `code` in the exception body ([authentication.md](authentication.md)):

| HTTP | `error.code`             | When                                                                    |
| ---- | ------------------------ | ----------------------------------------------------------------------- |
| 403  | `EMAIL_NOT_VERIFIED`     | Login with the right password to an unverified address (a code is sent) |
| 400  | `CODE_INVALID`           | Wrong emailed code; the message says how many tries are left            |
| 400  | `CODE_EXPIRED`           | The code's 10 minutes are up                                            |
| 400  | `CODE_ATTEMPTS_EXCEEDED` | 5 wrong tries; only a new code works                                    |
| 400  | `LINK_INVALID`           | A reset link that was used or never issued                              |
| 400  | `LINK_EXPIRED`           | A reset link past its 30 minutes                                        |

Offline-capable writes add three ([§8](#8-offline-capable-writes)):

| HTTP | `error.code`      | When                                                                                    |
| ---- | ----------------- | --------------------------------------------------------------------------------------- |
| 412  | `RECORD_CHANGED`  | `If-Match` names a version the record has moved on from. Nothing was changed            |
| 410  | `RECORD_DELETED`  | A create sent again with the client id of a record deleted since. It isn't brought back |
| 426  | `CLIENT_OUTDATED` | The web build in `X-AutoMate-Client` is older than `MIN_WEB_CLIENT`; reload to update   |

Rules:

- Clients branch on `error.code`, never on `message`.
- 4xx `message` values are written for end users and are safe to display. 5xx bodies never contain internal details; look up `requestId` in the logs.
- `requestId` equals the `x-request-id` response header and appears in every server log line for that request.
- To throw with details, use `throw new ConflictException({ message: "...", details: [...] })`. Use a new `ErrorCode` only for a distinct client-handled case; add it to `packages/shared` first.

## 4. HTTP status codes

| Operation                                       | Success status                    |
| ----------------------------------------------- | --------------------------------- |
| `GET`                                           | 200                               |
| `POST` (create)                                 | 201, returns the created resource |
| `PATCH` (partial update)                        | 200, returns the updated resource |
| `DELETE`                                        | 204, no body                      |
| Action endpoints (`POST /vehicles/:id/archive`) | 200                               |

Use `PATCH` for updates. Avoid `PUT` unless the client really replaces the whole resource.

## 5. Validation

- Define the schema once in `packages/shared` (e.g. `createFuelEntrySchema`), and use it in the web form (zodResolver) and the API DTO: `class CreateFuelEntryDto extends createZodDto(createFuelEntrySchema) {}`.
- The global `ZodValidationPipe` validates any `createZodDto` parameter (`@Body()`, `@Query()`, `@Param()`). Plain types are not validated, so always use a DTO for input.
- Zod's `.strict()` / default stripping decides unknown keys. Prefer the default (unknown keys stripped) for forward compatibility.
- Business rules that need the database (odometer must not go backwards, vehicle belongs to user) live in the service and fail with 400/404/409, not in the schema.

## 6. Authentication

`Authorization: Bearer <accessToken>` on every request except `@Public()` routes (`/health` and `/auth/*`).

- Access tokens come from `POST /auth/verify-email`, `/auth/login` and `/auth/refresh`, as `AuthSession` in the envelope's `data`. `POST /auth/register` only emails a code (`202`).
- The refresh token is never in a body. It lives in the httpOnly cookie `automate_rt` (path `/api/v1/auth`), so browser clients must send credentials (`withCredentials: true`).
- On a 401 from any other route, call `POST /auth/refresh` once and retry. If that also returns 401, the user is signed out. (An access token returns 401 as soon as its session is deleted, even before it expires.)
- `POST /auth/register` answers a taken email exactly like a new one (no `409`), so accounts can't be discovered. Signed-in routes may still name a field: `POST /users/me/email` returns **409 `CONFLICT`** for a taken address with `details: [{ field: "email", message }]`. Clients read `details` as field errors whenever they have the `FieldError` shape, whatever the code.
- Cookie routes called from an origin outside `FRONTEND_URL` get **403 `FORBIDDEN`**.

Details: [backend.md §6](backend.md#6-authentication).

## 7. Swagger

- UI at `/api/docs` and JSON at `/api/docs/json`. Enabled by default outside production; `SWAGGER_ENABLED=true` turns it on in production (put it behind auth first).
- Per controller: `@ApiTags("<module>")`, plus `@ApiBearerAuth()` unless it's public.
- Per route: `@ApiOperation({ summary })`, `@ApiEnvelopeResponse(Dto | schema, { status, description })` for the success shape, and `@ApiErrorResponses(401, 404, ...)` for route-specific errors. 429 and 500 are documented globally.
- `createZodDto` classes produce their OpenAPI schema automatically (via `cleanupOpenApiDoc`), so don't hand-write `@ApiProperty` for Zod DTOs.

## 8. Offline-capable writes

What lets the web replay writes it queued offline (plan: `docs/offline-readiness-assessment.md` §5; web side: [offline.md](offline.md) §6). Helpers in `apps/api/src/common/sync/`.

- **Creates take a client id.** Vehicles, fill-ups, expenses, service records, schedules, parts, inspections, workshops, trips, trip plans, trip costs, scans, reminders, documents, budgets, recurring payments, loans with their rate changes, extra payments and bank balances, custom expense categories, refunds, trip types and a part's inspection accept an optional `id` (UUID); schedules added from a template carry one each, and the first says whether the set was added. The same request sent again (same id, same user, same vehicle or trip) answers 201 with the record it already made; nothing is created twice. The same id anywhere else (another vehicle, another account) is 409 `CONFLICT` with no record in the answer. A record deleted since answers 410 `RECORD_DELETED`, for 90 days. Use `alreadyCreated(tx, userId, input.id, (id) => tx.<model>.findFirst({ where: { id, userId, <parent> } }))` first thing inside the create's transaction.
- **`If-Match` on edits and deletes** of vehicles, fill-ups, expenses, service records, schedules, inspections, trips, trip costs, reminders, documents, budgets, recurring payments, loans, custom categories, workshops, parts and trip plans: the record's `updatedAt` as the client last saw it, in quotes (`If-Match: "2026-12-10T09:30:00.123Z"`). A record changed since answers 412 `RECORD_CHANGED` and nothing is written; fetch it and decide. Without the header nothing is checked, as before. A header in any other form is 400. In code: `@IfMatch() expected: Date | undefined` and `@Preconditioned()` (Swagger) on the route, `assertUnchanged(row, expected)` after the locked read inside the transaction, or `updateMany`/`deleteMany` with `atVersion(expected)` then `assertWritten(count, expected)`.
- **A delete sent again is 404.** The client counts that as done.
- **Actions sent twice change nothing more.** Pausing or resuming a schedule, snoozing a notification and reopening a reminder are idempotent; so are paying, skipping or postponing a recurring payment's due date (a paid one is returned as it is), cancelling a cancelled schedule or plan, marking a plan done (its trip is returned), marking a part removed on the same date, "mark all read", dashboard dismissals and a bulk trip delete (trips already deleted count as done; ids never seen are still 404). A reminder's done names its date (`POST /reminders/:id/done` with `{ "dueDate": "2026-12-15" }`): a repeating one that has already moved past that date is returned as it is, so a replay never skips a date. Without a body it's marked done for whatever date it's on, as before.
- **`X-AutoMate-Client`**: the web's build time, on every request. With `MIN_WEB_CLIENT` set, an older build gets 426 `CLIENT_OUTDATED` before the rate limit and the sign-in check. Requests without the header are never refused.
- **`X-AutoMate-Op`**: the id of a queued write, the same on every retry. Logged as `op` next to the request id when it is a UUID.
- **A new table the web can create offline** needs the delete trigger too (`record_sync_tombstone`, migrations `20261210120000_add_sync_tombstones` and `20261211120000_add_expense_sync_tombstones`; a loan's rate changes and statements use `record_rate_change_tombstone`, which takes the user from its loan).
- CORS reflects the request's headers, so these need no CORS change.
