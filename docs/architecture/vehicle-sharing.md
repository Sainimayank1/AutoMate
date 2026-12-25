# Vehicle sharing and ownership: design

One vehicle used by several accounts, each with a role, and moving a vehicle to a new owner. User guide: [guides/vehicle-sharing.md](../guides/vehicle-sharing.md).

## 1. Decisions

- **`vehicles.user_id` stays the one owner.** Members are rows in `vehicle_members`; the owner has none. There's no second place that says who owns a vehicle, so exactly one owner is guaranteed by the column itself.
- **A vehicle's records stay in its owner's account.** A fill-up a driver adds has the owner's `user_id` and the driver's `created_by_id`. Every module's existing `where: { userId }` queries, totals and unique keys keep working, and a vehicle nobody shares behaves exactly as before.
- **One permission table** (`VEHICLE_ROLE_GRANTS`, `packages/shared/src/vehicles/sharing.schema.ts`). The API enforces it; the web reads the same table only to hide what would be refused.

## 2. How a request is authorised

1. **`VehicleAccessGuard`** (global, after `JwtAuthGuard`) reads the route's `@VehicleAccess(permission, locator)`. The locator finds the vehicle the request is about: its `vehicleId`, or the record in the path. The guard looks up the user's role on it.
   - No role: nothing is set, the service looks among the user's own records, and a stranger gets the usual **404**.
   - A role that lacks the permission: **403** with the reason.
   - Allowed: the request gets a `VehicleScope` (vehicle, owner, role).
2. **`@RecordOwner()`** gives the service the owner's id when a member acts on a shared vehicle, and the user's own id otherwise.
3. **Containment** (`src/database/vehicle-scope.extension.ts`): while a member acts, every Prisma query on a vehicle's record is also filtered to that one vehicle, and writing another `vehicleId` is refused. An id of another of the owner's vehicles finds nothing, even if a service forgot to check.
4. **Authorship:** the same extension stamps `created_by_id` / `updated_by_id` with the signed-in user, over anything sent.

**Adding a route or table:** put `@VehicleAccess` on every route about a vehicle or its records, and use `@RecordOwner()` instead of `@CurrentUser("id")`. Add a new record table to `VEHICLE_FILTERS` (and `AUTHORED`) in the extension and to `VEHICLE_RECORD_TABLES` in `modules/transfers/hand-over.ts` (an e2e test fails if a table is missed there). **Raw SQL isn't covered by the extension:** it must filter by `vehicle_id` itself. For an answer that mixes areas, ask `maySee(permission)`.

## 3. Who may do what

|                                                                                      | Owner | Co-owner | Admin | Driver | Viewer |
| ------------------------------------------------------------------------------------ | ----- | -------- | ----- | ------ | ------ |
| See the vehicle, its members, activity, fuel, expenses, maintenance, trips and scans | ✓     | ✓        | ✓     | ✓      | ✓      |
| Add fuel, expenses, maintenance, trips and scans                                     | ✓     | ✓        | ✓     | ✓      | –      |
| Edit and delete those records                                                        | ✓     | ✓        | ✓     | own    | –      |
| Open documents (`documents.read`), ask the assistant                                 | ✓     | ✓        | ✓     | ✓      | –      |
| Add, edit and delete documents                                                       | ✓     | ✓        | ✓     | –      | –      |
| Loans, budgets, recurring payments, ownership cost, purchase price (`finance.*`)     | ✓     | ✓        | ✓     | –      | –      |
| Invite, remove and change roles, below one's own role                                | ✓     | ✓        | ✓     | –      | –      |
| Edit the vehicle, its photo, archive and restore                                     | ✓     | ✓        | –     | –      | –      |
| Delete the vehicle, transfer it                                                      | ✓     | –        | –     | –      | –      |

Anyone but the owner can leave. An admin manages drivers and viewers only; nobody can raise a role to their own or above. Changing or removing a role takes effect on the next request: it's never cached in a token.

The vehicle comes back without its purchase price for roles lacking `finance.read`, and without its VIN and engine number for those lacking `documents.read`. Search, the dashboard, the activity list and notifications leave out what the role can't open. The dashboard's expiry card is left out for a viewer, and its status says that documents aren't shown rather than missing.

## 4. Invitations

- Table `vehicle_invitations`: email, role, SHA-256 of a random secret, status, expiry (7 days). A partial unique index allows one open invitation per vehicle and email.
- The link is `/invitation#token=…`: the part after `#` never reaches a server log, and the web sends it in a request body. It is shown to the inviter once and emailed (if email is set up).
- **The link only opens the invitation.** Accepting needs an account whose verified email is the invited one; anyone else gets 404. Opening it never accepts it. An answered, revoked or replaced link doesn't work; resending makes a new secret.
- The inviter gets the same answer whether the email has an account or not.
- On accepting, the inviter's right to give that role is checked again, along with the 20-person limit and the currency: amounts are never converted, so both accounts must use the same one.
- Limits: 10 requests a minute, 30 invitations a day per inviter, one minute between resends.

## 5. Ownership transfer

Extends the transfer in [backup.md](backup.md): an email, a one-time code given to the buyer outside AutoMate, 7 days, one open offer per vehicle. The offer also says what happens to access: `keepAccessAs` (a role for the previous owner, or none) and `keepMembers` (default false).

Accepting runs in one transaction, with the offer claimed first (two accepts, or an accept and a cancel, can't both win) and the vehicle locked:

1. `vehicles.user_id` and `user_id` on every record change **in place** (`hand-over.ts`): ids, dates, files and authors stay.
2. Custom categories, trip types, workshops and stations the records use are matched by name in the new owner's lists, or copied. An expense split with a vehicle that stays behind becomes two separate ones.
3. Open invitations are revoked. Members are removed unless kept. The previous owner becomes a member if the offer said so.
4. The people affected are told and the activity gets a line.

If any step fails, nothing changes. Until then the owner is still the owner. **It changes accounts in AutoMate only, never the vehicle's registration (RC)**; both sides of the web say so.

## 6. Activity

`vehicle_activity` is append-only: `VehicleActivityInterceptor` adds a line after each successful write on a `@VehicleAccess` route, and membership and transfer changes add theirs inside their own transaction. It holds who, what, the record's id, a short subject and amount; no before and after values. Reads leave out areas the reader's role can't see.

## 7. API

All under `/api/v1`, in the usual envelope; lists are paginated.

| Endpoint                                           | Who                       | Notes                                                                        |
| -------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------- |
| `GET /vehicles`, `GET /vehicles/:id`               | any role                  | Now include shared vehicles, with `access: { role, ownerName, memberCount }` |
| `GET /vehicles/:id/members`                        | any role                  | The owner first                                                              |
| `PATCH /vehicles/:id/members/:userId`              | admin and up              | `{ role }`                                                                   |
| `DELETE /vehicles/:id/members/:userId`             | admin and up, or yourself | Your own id leaves                                                           |
| `GET`, `POST /vehicles/:id/invitations`            | admin and up              | `{ email, role }`; the answer has `link` once                                |
| `GET /vehicles/:id/contributors`                   | any role                  | Names for `createdById` / `updatedById`                                      |
| `GET /vehicles/:id/activity`                       | any role                  | Newest first                                                                 |
| `GET /vehicle-invitations`                         | you                       | Open invitations to your email                                               |
| `POST /vehicle-invitations/lookup`                 | you                       | `{ token }`                                                                  |
| `POST /vehicle-invitations/:id/accept`, `…/reject` | the invited account       |                                                                              |
| `POST /vehicle-invitations/:id/revoke`, `…/resend` | admin and up              | Resend returns a new `link`                                                  |
| `POST /vehicle-transfers`                          | owner                     | Adds optional `keepAccessAs`, `keepMembers`                                  |
| `GET /vehicle-transfers`                           | you                       | Adds an optional `vehicleId` filter                                          |

Refusals: 404 when you can't know the record exists, 403 when your role doesn't allow it, 409 when it's already answered or a limit or currency stands in the way, 429 when it's too often.

## 8. The other modules

| Module                                          | On a shared vehicle                                                                                                                                                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fuel, Expenses, Maintenance, Trips, Diagnostics | By role, with `vehicleId`. Categories, trip types, workshops and stations are the owner's: members use them, only the owner manages them                                                                     |
| Expenses                                        | A member can't split an expense with another vehicle                                                                                                                                                         |
| Documents                                       | Viewers can't open them. Personal papers (no vehicle) are never shared                                                                                                                                       |
| Dashboard, Analytics                            | The dashboard follows the active vehicle. Fleet analytics counts your own vehicles only                                                                                                                      |
| Notifications                                   | Due service and expiring documents reach members whose role can see them; your own reminders stay yours. New: invited, joined, declined, revoked, role changed, removed, left, transfer accepted or declined |
| Assistant                                       | Needs `assistant.use`. The question goes to the vehicle's manual only, never its records, and each person sees only their own history. The assistant can't change members or ownership                       |
| Search                                          | Shared vehicles by name; their documents if the role may read them                                                                                                                                           |
| Backup & Export                                 | Your own vehicles only                                                                                                                                                                                       |
| Offline                                         | Reads and record writes work as for your own vehicles; the role is checked when a waiting change is sent. Members, invitations and transfers need the connection                                             |
| Account deletion                                | The owner's vehicles are deleted for everyone. A member's records stay, shown as added by "a former member"                                                                                                  |

## 9. Migration and rollback

`20261225061627_add_vehicle_sharing` only adds: three tables, two enums, authorship columns (filled from `user_id`, without touching `updated_at`) and two transfer columns. `pnpm --filter @automate/api prisma:deploy` applies it. No new environment variables; the emailed link uses `APP_WEB_URL`.

To undo it: deploy the previous API first, then

```bash
psql "$DATABASE_URL" -f apps/api/prisma/migrations/20261225061627_add_vehicle_sharing/down.sql
psql "$DATABASE_URL" -c "DELETE FROM _prisma_migrations WHERE migration_name = '20261225061627_add_vehicle_sharing'"
```

Memberships, invitations, activity and authorship are lost; vehicles and records stay with their owners. Checked: afterwards the schema is identical to the one before.

## 10. Limits

- Lists asked for without a `vehicleId` cover your own vehicles only.
- A trip plan's reminder goes to the vehicle's owner, not to the member who planned it.
- Activity starts when sharing is deployed and isn't in backups or pruned.
- The recipient of a transfer isn't emailed: they see it in the app.
- Roles are fixed: there are no custom roles or per-person permissions.

Tested in `test/sharing.e2e-spec.ts` (the role table route by route, ids of other vehicles, authorship, invitations, removal, transfer), `test/transfers.e2e-spec.ts`, `vehicle-scope.extension.spec.ts`, `vehicle-roles.spec.ts`, `sharing.test.tsx` and `garage.test.tsx`.
