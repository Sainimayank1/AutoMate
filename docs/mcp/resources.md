# MCP server: resources

Read-only context by address, as JSON (`{ "data": …, "meta": … }`). Each one is a tool's answer, so it
needs that tool's scope and passes the same checks. A vehicle that doesn't exist and one that isn't
yours get the same "not found".

| Address                                           | From                            | Scope                       |
| ------------------------------------------------- | ------------------------------- | --------------------------- |
| `automate://vehicles`                             | `list_vehicles` (first 100)     | `automate.vehicles.read`    |
| `automate://vehicles/{vehicleId}/overview`        | `get_vehicle_dashboard`         | `automate.analytics.read`   |
| `automate://vehicles/{vehicleId}/specifications`  | `get_vehicle_details`           | `automate.vehicles.read`    |
| `automate://vehicles/{vehicleId}/maintenance`     | `get_maintenance_summary`       | `automate.maintenance.read` |
| `automate://vehicles/{vehicleId}/fuel-history`    | `list_fuel_records` (latest 50) | `automate.fuel.read`        |
| `automate://vehicles/{vehicleId}/expense-summary` | `get_expense_summary`           | `automate.expenses.read`    |
| `automate://vehicles/{vehicleId}/diagnostics`     | `get_diagnostic_trouble_codes`  | `automate.diagnostics.read` |
| `automate://vehicles/{vehicleId}/documents`       | `list_vehicle_documents`        | `automate.documents.read`   |
| `automate://vehicles/{vehicleId}/reminders`       | `get_vehicle_reminders`         | `automate.analytics.read`   |

Change notifications aren't sent: read again for fresh data.
