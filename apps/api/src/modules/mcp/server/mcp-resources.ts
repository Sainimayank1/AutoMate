/** Read-only context by address. Each is a tool's answer, so it has that tool's scope and checks. */
export interface McpResource {
  name: string;
  uri: string;
  title: string;
  description: string;
  tool: string;
  args?: Record<string, unknown>;
}

const ofVehicle = (
  part: string,
  title: string,
  tool: string,
  description: string,
  args?: Record<string, unknown>,
): McpResource => ({
  name: `vehicle-${part}`,
  uri: `automate://vehicles/{vehicleId}/${part}`,
  title,
  description,
  tool,
  args,
});

export const mcpResources: readonly McpResource[] = [
  {
    name: "vehicles",
    uri: "automate://vehicles",
    title: "Vehicles",
    description: "The vehicles this person owns or shares, with their ids and roles.",
    tool: "list_vehicles",
    args: { pageSize: 100 },
  },
  ofVehicle(
    "overview",
    "Vehicle overview",
    "get_vehicle_dashboard",
    "This month at a glance, compared with last month.",
  ),
  ofVehicle(
    "specifications",
    "Vehicle specifications",
    "get_vehicle_details",
    "Make, model, registration, engine and purchase details.",
  ),
  ofVehicle(
    "maintenance",
    "Maintenance",
    "get_maintenance_summary",
    "What's due, the latest services and a year's spending.",
  ),
  ofVehicle("fuel-history", "Fuel history", "list_fuel_records", "The latest fill-ups.", {
    pageSize: 50,
  }),
  ofVehicle(
    "expense-summary",
    "Expense summary",
    "get_expense_summary",
    "Spending this month and this year.",
  ),
  ofVehicle(
    "diagnostics",
    "Fault codes",
    "get_diagnostic_trouble_codes",
    "The fault codes the saved scans reported.",
  ),
  ofVehicle(
    "documents",
    "Documents",
    "list_vehicle_documents",
    "Document details and expiry, without files.",
  ),
  ofVehicle("reminders", "Reminders", "get_vehicle_reminders", "The person's open reminders."),
];
