# MCP server: tools

Names, scopes and descriptions are what apps see, from `apps/api/src/modules/mcp/tools`. Each tool's
exact input is in its schema (`tools/list`), built from the same zod schemas as the REST API; unknown
fields are refused.

## Answers

Every tool answers with structured content, and the same JSON as text:

```json
{ "success": true, "data": [{ "id": "…" }], "meta": { "page": 1, "pageSize": 20, "total": 134 } }
```

`meta` is on lists. A failure has `isError` and:

```json
{ "success": false, "error": { "code": "NOT_FOUND", "message": "Vehicle not found" } }
```

- Codes are the REST API's, plus `TIMEOUT`, `CONFIRMATION_REQUIRED` and `NOT_CONFIRMED`. Input that
  doesn't fit the schema is answered by the SDK as an error in text.
- Lists take `page` and `pageSize` (at most 100), and the filters and sorting of their REST route.
- Money and quantities are decimal strings, distances are km.
- Every delete, and every tool marked "asks", first [asks a person](authorization.md#what-needs-a-persons-yes).
- Left out of answers: links to files and photos (only `open_document_file` gives one), the ids of who
  added a record, and email addresses, except whom an invitation or transfer was sent to.

## Vehicles

| Tool                  | Kind   | Scope                      | What it does                                                                                                                                                  |
| --------------------- | ------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_vehicles`       | read   | `automate.vehicles.read`   | The vehicles this person owns or shares, with their role on each. Start here: the other tools need a vehicle's id.                                            |
| `get_vehicle_details` | read   | `automate.vehicles.read`   | One vehicle's specifications: make, model, registration, fuel, engine, odometer and purchase details.                                                         |
| `update_vehicle`      | update | `automate.vehicles.update` | Change a vehicle's details. Send only the fields that change; null clears one.                                                                                |
| `create_vehicle`      | create | `automate.vehicles.manage` | Add a vehicle to this person's garage; they own it. Set vehicle.id to a new UUID and send the same one when retrying.                                         |
| `archive_vehicle`     | update | `automate.vehicles.manage` | Hide a vehicle from the lists and keep every record, such as one that was sold. restore_vehicle brings it back.                                               |
| `restore_vehicle`     | update | `automate.vehicles.manage` | Bring an archived vehicle back to the lists.                                                                                                                  |
| `delete_vehicle`      | delete | `automate.vehicles.manage` | Delete a vehicle for good, with every record made for it, after the person confirms. Only its owner can. Suggest archive_vehicle first: it keeps the records. |
| `get_vehicle_members` | read   | `automate.vehicles.read`   | The people a vehicle is shared with and their roles.                                                                                                          |

## Members and ownership

| Tool                         | Kind          | Scope                         | What it does                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------- | ------------- | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_vehicle_invitations`   | read          | `automate.members.manage`     | Invitations to a vehicle that are waiting for an answer, expired ones included.                                                                                                                                                                                                                                                                      |
| `invite_vehicle_member`      | create (asks) | `automate.members.manage`     | Email someone an invitation to a vehicle with a role below your own, after the person confirms. Nothing is shared until they accept it in AutoMate.                                                                                                                                                                                                  |
| `cancel_vehicle_invitation`  | update        | `automate.members.manage`     | Withdraw an invitation nobody has answered yet. Its link stops working.                                                                                                                                                                                                                                                                              |
| `update_vehicle_member_role` | update (asks) | `automate.members.manage`     | Change what a member may do on a vehicle, after the person confirms. Only people and roles below your own.                                                                                                                                                                                                                                           |
| `remove_vehicle_member`      | delete        | `automate.members.manage`     | End a member's access to a vehicle, after the person confirms. With their own userId, the person leaves the vehicle. The records they added stay.                                                                                                                                                                                                    |
| `list_ownership_transfers`   | read          | `automate.ownership.transfer` | Offers this person made to give a vehicle to another account, newest first, with their status.                                                                                                                                                                                                                                                       |
| `offer_ownership_transfer`   | create (asks) | `automate.ownership.transfer` | Offer a vehicle, with all its records, to another AutoMate account, after the person confirms. Only its owner can. The answer has a one-time code that is never shown again: give it to the person, who passes it to the new owner. Nothing moves until the new owner accepts in AutoMate with that code. This isn't the registration (RC) transfer. |
| `cancel_ownership_transfer`  | update        | `automate.ownership.transfer` | Withdraw an offer that hasn't been accepted. The vehicle stays with its owner.                                                                                                                                                                                                                                                                       |

## Fuel

| Tool                 | Kind   | Scope                 | What it does                                                                                                                                                                          |
| -------------------- | ------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_fuel_records`  | read   | `automate.fuel.read`  | A vehicle's fill-ups, newest first: odometer in km, quantity (litres, kg for CNG, kWh for electric), price, amount and mileage.                                                       |
| `get_fuel_record`    | read   | `automate.fuel.read`  | One fill-up in full.                                                                                                                                                                  |
| `get_fuel_analytics` | read   | `automate.fuel.read`  | A vehicle's mileage (average, latest and by month), fuel spending and cost per km. Mileage counts full tank to full tank.                                                             |
| `create_fuel_record` | create | `automate.fuel.write` | Log a fill-up. Money and quantities are decimal strings; the amount must match quantity × price. Set record.id to a new UUID and send the same one when retrying, so it's saved once. |
| `update_fuel_record` | update | `automate.fuel.write` | Change a fill-up. Send only the fields that change; null clears one.                                                                                                                  |
| `delete_fuel_record` | delete | `automate.fuel.write` | Delete a fill-up for good, after the person confirms.                                                                                                                                 |

## Expenses

| Tool                          | Kind   | Scope                     | What it does                                                                                                                                                                                                                                                                                                                               |
| ----------------------------- | ------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `list_vehicle_expenses`       | read   | `automate.expenses.read`  | Expenses with filters (vehicle, dates, category, amount, search) and sorting. A vehicle shared with this person needs its vehicleId; without one, only their own vehicles are listed.                                                                                                                                                      |
| `get_expense_details`         | read   | `automate.expenses.read`  | One expense in full.                                                                                                                                                                                                                                                                                                                       |
| `get_expense_summary`         | read   | `automate.expenses.read`  | Spending this month and this year, by category, for one vehicle or all of the person's own.                                                                                                                                                                                                                                                |
| `get_monthly_expense_summary` | read   | `automate.expenses.read`  | Spending in each of the last 12 months by group, each beside the same month a year earlier.                                                                                                                                                                                                                                                |
| `get_vehicle_ownership_cost`  | read   | `automate.expenses.read`  | What a vehicle costs over a period: running, ownership and financing costs, and cost per km.                                                                                                                                                                                                                                               |
| `get_expense_insights`        | read   | `automate.expenses.read`  | Findings worked out from a vehicle's expenses, such as unusual spending.                                                                                                                                                                                                                                                                   |
| `list_expense_categories`     | read   | `automate.expenses.read`  | The categories and subcategories an expense can have. Their ids are needed to add an expense; name the vehicle when it's a shared one.                                                                                                                                                                                                     |
| `create_vehicle_expense`      | create | `automate.expenses.write` | Add an expense. allocation says which vehicle, e.g. {"mode":"single","vehicleId":"…"}; categoryId comes from list_expense_categories. Fill-ups go through create_fuel_record and workshop visits through create_maintenance_record instead: they make their own expense. Set expense.id to a new UUID and send the same one when retrying. |
| `update_vehicle_expense`      | update | `automate.expenses.write` | Change an expense. Send only the fields that change; null clears one.                                                                                                                                                                                                                                                                      |
| `delete_vehicle_expense`      | delete | `automate.expenses.write` | Delete an expense for good, after the person confirms.                                                                                                                                                                                                                                                                                     |

## Maintenance

| Tool                           | Kind   | Scope                        | What it does                                                                                                                                                                                                                                |
| ------------------------------ | ------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_maintenance_records`     | read   | `automate.maintenance.read`  | A vehicle's service and repair records, newest first, with filters for dates, type, amount and odometer.                                                                                                                                    |
| `get_maintenance_record`       | read   | `automate.maintenance.read`  | One service record in full, with its items and costs.                                                                                                                                                                                       |
| `get_maintenance_summary`      | read   | `automate.maintenance.read`  | What's overdue and due, the latest services and maintenance spending of a period.                                                                                                                                                           |
| `get_upcoming_maintenance`     | read   | `automate.maintenance.read`  | A vehicle's service schedules, the most urgent first: what's overdue, due soon or later, by date and odometer.                                                                                                                              |
| `get_maintenance_plan`         | read   | `automate.maintenance.read`  | What a vehicle is expected to need in the coming months, from its schedules.                                                                                                                                                                |
| `get_maintenance_cost_summary` | read   | `automate.maintenance.read`  | Maintenance and repair costs by month and category, and cost per km.                                                                                                                                                                        |
| `get_component_history`        | read   | `automate.maintenance.read`  | The parts fitted to a vehicle (tyres, battery, brakes…), or with state "history" the replaced and removed ones.                                                                                                                             |
| `create_maintenance_record`    | create | `automate.maintenance.write` | Log a service or repair that was done. Its cost becomes an expense by itself. Money is a decimal string; with a cost breakdown, leave totalAmount out. Set record.id to a new UUID and send the same one when retrying, so it's saved once. |
| `update_maintenance_record`    | update | `automate.maintenance.write` | Change a service record. Send only the fields that change; null clears one; items replaces the whole list.                                                                                                                                  |
| `delete_maintenance_record`    | delete | `automate.maintenance.write` | Delete a service record and its expense for good, after the person confirms.                                                                                                                                                                |

## Trips

| Tool                   | Kind   | Scope                  | What it does                                                                                                                                                                                                               |
| ---------------------- | ------ | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_trips`           | read   | `automate.trips.read`  | Logged trips with filters (vehicle, dates, type, distance, places) and sorting. A vehicle shared with this person needs its vehicleId.                                                                                     |
| `get_trip_details`     | read   | `automate.trips.read`  | One trip in full, with its stops.                                                                                                                                                                                          |
| `get_trip_expenses`    | read   | `automate.trips.read`  | What one trip cost: tolls, food, stays and the fill-ups linked to it.                                                                                                                                                      |
| `get_trip_statistics`  | read   | `automate.trips.read`  | Distance and trips over a period, by type and by day, week or month.                                                                                                                                                       |
| `get_trip_analytics`   | read   | `automate.trips.read`  | How a vehicle is used over a period compared with the one before: lengths, times of day, places and costs.                                                                                                                 |
| `list_trip_categories` | read   | `automate.trips.read`  | The types a trip can have. Their ids are needed to add a trip.                                                                                                                                                             |
| `create_trip`          | create | `automate.trips.write` | Log a trip that was made. Use method ODOMETER with startKm and endKm, or DISTANCE with distanceKm; ROUTE works only in AutoMate itself. Set trip.id to a new UUID and send the same one when retrying, so it's saved once. |
| `update_trip`          | update | `automate.trips.write` | Change a trip. Send only the fields that change; null clears one; stops replaces the whole list.                                                                                                                           |
| `delete_trip`          | delete | `automate.trips.write` | Delete a trip for good, after the person confirms.                                                                                                                                                                         |

## Documents

| Tool                       | Kind   | Scope                      | What it does                                                                                                                                                                     |
| -------------------------- | ------ | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_vehicle_documents`   | read   | `automate.documents.read`  | Documents (insurance, PUC, registration…) with their expiry, filtered by vehicle, type or state. Details only: open_document_file opens a file.                                  |
| `get_document_metadata`    | read   | `automate.documents.read`  | One document's details: number, issuer, dates, notes and the names of its files.                                                                                                 |
| `get_document_expiry`      | read   | `automate.documents.read`  | How many documents are valid, expiring and expired, for one vehicle or all.                                                                                                      |
| `create_document_metadata` | create | `automate.documents.write` | Add a document's details. Its file is attached in AutoMate. Set document.id to a new UUID and send the same one when retrying.                                                   |
| `update_document_metadata` | update | `automate.documents.write` | Change a document's details. Send only the fields that change; null clears one.                                                                                                  |
| `open_document_file`       | read   | `automate.documents.files` | A link to view or download one of a document's files. It works for 5 minutes for anyone who has it: give it only to the person who asked. File ids are in get_document_metadata. |
| `delete_document`          | delete | `automate.documents.write` | Delete a document and its files for good, after the person confirms.                                                                                                             |

## Diagnostics

| Tool                           | Kind | Scope                       | What it does                                                                                                                                                                       |
| ------------------------------ | ---- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_diagnostic_scans`        | read | `automate.diagnostics.read` | A vehicle's saved OBD scans, newest first (the first is the latest). They are past readings: AutoMate has no live connection to the vehicle.                                       |
| `get_diagnostic_scan`          | read | `automate.diagnostics.read` | One saved scan: fault codes, the freeze frame recorded with a fault, counters, and what changed since the scan before.                                                             |
| `get_diagnostic_trouble_codes` | read | `automate.diagnostics.read` | Every fault code a vehicle's scans reported: first and last seen, whether it's in the latest scan, and repairs logged for it. A code missing from a scan is not proof of a repair. |
| `get_diagnostic_code_details`  | read | `automate.diagnostics.read` | The standard title and common causes of a fault code such as P0301. Manufacturer codes are said to be unknown, never guessed.                                                      |

## Analytics

| Tool                           | Kind | Scope                     | What it does                                                                                                                                                |
| ------------------------------ | ---- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_vehicle_dashboard`        | read | `automate.analytics.read` | One vehicle at a glance over a period and compared with the one before: spending, mileage, distance, upcoming services, documents and what needs attention. |
| `get_recent_records`           | read | `automate.analytics.read` | A vehicle's latest fill-ups, expenses, services, trips and documents in one list.                                                                           |
| `get_vehicle_activity_history` | read | `automate.analytics.read` | Who added, changed or deleted what on a vehicle, newest first, including changes of members and of ownership.                                               |
| `compare_vehicles`             | read | `automate.analytics.read` | The person's own vehicles side by side over a period: cost, distance, mileage and cost per km.                                                              |
| `get_vehicle_reminders`        | read | `automate.analytics.read` | The person's own reminders, open or done, for one vehicle or all.                                                                                           |

## Asked for under another name

| Suggested                                                | Use                                                                              |
| -------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `get_vehicle_overview`, `compare_vehicle_periods`        | `get_vehicle_dashboard` (compares with the period before)                        |
| `get_vehicle_service_history`, `get_maintenance_history` | `list_maintenance_records`                                                       |
| `get_vehicle_documents`                                  | `list_vehicle_documents`                                                         |
| `get_vehicle_ownership_history`                          | `get_vehicle_activity_history` (includes transfers)                              |
| `get_mileage_trends`, `get_fuel_efficiency_summary`      | `get_fuel_analytics`                                                             |
| `get_vehicle_cost_per_km`                                | `get_vehicle_ownership_cost`                                                     |
| `get_latest_vehicle_diagnostics`                         | `list_diagnostic_scans` (the first is the latest)                                |
| `get_vehicle_health_summary`                             | The `vehicle_health_analysis` [prompt](prompts.md): AutoMate has no health score |
| `get_sensor_readings`, `get_sensor_history`              | Not available: only a saved scan's freeze frame and counters are stored          |
