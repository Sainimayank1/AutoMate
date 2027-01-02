# MCP server: authorization

A tool call has to pass three checks, all in the API. Nothing depends on the AI following instructions.

1. **The connection's permissions** (scopes), chosen by the person who connected the app.
2. **The person's role on the vehicle**, the same rule as in the app
   ([vehicle sharing](../architecture/vehicle-sharing.md)).
3. **The record belongs to that vehicle and account.**

Who is calling comes only from the token. Vehicle ids and other arguments say what is asked for, never
what is allowed.

## Permissions

| Scope                         | Allows                                                                    |
| ----------------------------- | ------------------------------------------------------------------------- |
| `automate.vehicles.read`      | Vehicles and who shares them                                              |
| `automate.vehicles.update`    | Changing vehicle details                                                  |
| `automate.vehicles.manage`    | Adding, archiving, restoring and deleting vehicles                        |
| `automate.members.manage`     | Inviting people, changing their role, removing them                       |
| `automate.ownership.transfer` | Offering a vehicle to a new owner                                         |
| `automate.fuel.read`          | Fill-ups and mileage                                                      |
| `automate.fuel.write`         | Adding, changing and deleting fill-ups                                    |
| `automate.expenses.read`      | Expenses and costs                                                        |
| `automate.expenses.write`     | Adding, changing and deleting expenses                                    |
| `automate.finance.read`       | Loans, recurring payments and budgets                                     |
| `automate.finance.write`      | Adding, changing and deleting them, and recording payments                |
| `automate.maintenance.read`   | Service history, schedules, inspections, parts, workshops                 |
| `automate.maintenance.write`  | Adding, changing and deleting service records                             |
| `automate.maintenance.manage` | Adding, changing and deleting schedules, inspections, parts and workshops |
| `automate.trips.read`         | Trips and trip plans                                                      |
| `automate.trips.write`        | Adding, changing and deleting trips and trip plans                        |
| `automate.documents.read`     | Document details and expiry, not files                                    |
| `automate.documents.write`    | Adding, changing and deleting documents, with their files                 |
| `automate.documents.files`    | Opening document files, by a 5-minute link                                |
| `automate.diagnostics.read`   | Saved scans and fault codes                                               |
| `automate.reminders.write`    | Adding, changing and deleting the person's reminders                      |
| `automate.analytics.read`     | Dashboard, recent records, history, comparison, reminders                 |

A write scope doesn't include the read one, nor the other way round. `automate.analytics.read` shows
figures from several areas (fuel, expenses, services, trips and documents) even without those areas'
own scopes.

Tools and resources without their scope aren't listed. Calling one anyway answers 403 with
`insufficient_scope` and the scope it needs.

## Roles

What each role may do is one table, `VEHICLE_ROLE_GRANTS` in
`packages/shared/src/vehicles/sharing.schema.ts`. For example a viewer can't see documents, a driver
changes only records they added, and only the owner and co-owners change vehicle details. A change made
by an app shows in the vehicle's history under the person it acts for. Removing someone from a vehicle
applies to their next call.

## What needs a person's yes

Every delete, inviting someone, changing a member's role, removing a member and offering a vehicle to a
new owner. These never run on the AI's word:

1. The first call checks the record and answers with a question that names it ("Delete the fill-up of
   2026-12-20 at 9200 km, amount 3000.00?"), using MCP elicitation.
2. The app shows it to the person and sends their answer back.
3. Only a yes, returned with the sealed state of that exact question, goes ahead. The state is signed,
   lasts 10 minutes, and fits only the same connection, tool and arguments.

An app that can't ask (one on a protocol before 2026-07-28, or without elicitation) is told to have the
record deleted, or the change made, in AutoMate.

**Limit:** the server can't see the person. An app that answers its own question could do any of
this within its scopes. Give write permissions only to apps you trust.

## Ownership transfers

Offering a vehicle moves nothing. The answer holds a one-time code, shown only then, that the person
passes to the new owner. The new owner accepts in AutoMate, signed in with the address the offer was
made to, and with the code. Until then the offer can be withdrawn. Accepting a transfer or an
invitation has no tool: that is done in AutoMate.

## Retries and conflicts

- **Creates** take an `id` chosen by the app. The same id again returns the record already made. Without
  one, a retry can make a duplicate.
- **Changes and deletes** take `expectedUpdatedAt`. If the record changed since, they are refused.
