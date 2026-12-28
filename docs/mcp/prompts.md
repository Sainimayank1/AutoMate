# MCP server: prompts

Ready-made requests an app can offer by name. Each takes a `vehicleId` and holds no records: it says
what to find out, which tools to use and what not to claim. Tools the connection has no scope for are
left out, and a prompt with none left isn't offered.

| Prompt                       | For                                                                 |
| ---------------------------- | ------------------------------------------------------------------- |
| `vehicle_overview`           | How the vehicle is doing and what needs attention                   |
| `vehicle_health_analysis`    | Overdue services, fault codes and mileage, as the records show them |
| `maintenance_planning`       | What to service next, and what can share a visit                    |
| `fuel_efficiency_analysis`   | How mileage moved, and likely reasons in the records                |
| `trip_preparation`           | Services, documents, codes and fuel before a longer trip            |
| `expense_analysis`           | Where the money goes, and what changed                              |
| `diagnostic_troubleshooting` | What the fault codes mean and what to check first                   |
