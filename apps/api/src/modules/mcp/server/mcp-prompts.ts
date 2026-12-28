import { z } from "zod";

/** Ready-made requests. They hold no data: they say which tools to use and how to read the answers. */
export interface McpPrompt {
  name: string;
  title: string;
  description: string;
  /** The tools it uses. Those the connection has no scope for are left out of the text. */
  tools: readonly string[];
  task: string;
}

export const promptArgs = z.object({
  vehicleId: z.uuid().describe("The vehicle's id, from list_vehicles"),
});

export const mcpPrompts: readonly McpPrompt[] = [
  {
    name: "vehicle_overview",
    title: "Vehicle overview",
    description: "How the vehicle is doing: costs, mileage, what's due and what needs attention.",
    tools: ["get_vehicle_details", "get_vehicle_dashboard", "get_vehicle_reminders"],
    task: "Give a short overview of this vehicle: what it is, how it was used and what it cost this month, and what needs attention, the most urgent first.",
  },
  {
    name: "vehicle_health_analysis",
    title: "Vehicle health",
    description: "What the records say about the vehicle's condition.",
    tools: [
      "get_maintenance_summary",
      "get_upcoming_maintenance",
      "get_diagnostic_trouble_codes",
      "get_fuel_analytics",
    ],
    task: "Describe the condition of this vehicle as its records show it: overdue services, fault codes still reported and any drop in mileage. Say what each point rests on. The records can't show what nobody logged, so never call the vehicle safe or free of faults.",
  },
  {
    name: "maintenance_planning",
    title: "Maintenance planning",
    description: "What to service next, and when.",
    tools: ["get_upcoming_maintenance", "get_maintenance_plan", "list_maintenance_records"],
    task: "Plan this vehicle's maintenance: what's overdue, what comes next by date and odometer, and which jobs could share one visit. Use past records for likely costs and say when there are none.",
  },
  {
    name: "fuel_efficiency_analysis",
    title: "Fuel efficiency",
    description: "How mileage has moved, and likely reasons in the records.",
    tools: ["get_fuel_analytics", "list_fuel_records", "list_maintenance_records"],
    task: "Explain how this vehicle's mileage has moved. Only full tank to full tank counts, so say how many cycles the figures rest on. Look in the records for reasons, and keep what they show apart from guesses.",
  },
  {
    name: "trip_preparation",
    title: "Trip preparation",
    description: "What to check before a longer trip.",
    tools: [
      "get_upcoming_maintenance",
      "get_document_expiry",
      "list_vehicle_documents",
      "get_diagnostic_trouble_codes",
      "get_fuel_analytics",
    ],
    task: "Prepare this vehicle for a longer trip: services due before or during it, documents that expire, open fault codes, and the likely fuel need from its own mileage. Ask for the distance and dates if they aren't known.",
  },
  {
    name: "expense_analysis",
    title: "Expense analysis",
    description: "Where the money goes, and what changed.",
    tools: [
      "get_expense_summary",
      "get_monthly_expense_summary",
      "get_vehicle_ownership_cost",
      "get_expense_insights",
    ],
    task: "Explain what this vehicle costs: the largest categories, months that stand out, cost per km and what changed from last year. Use the figures as they are; don't add categories up yourself when a total is given.",
  },
  {
    name: "diagnostic_troubleshooting",
    title: "Fault code troubleshooting",
    description: "What the reported fault codes mean and what to check first.",
    tools: [
      "list_diagnostic_scans",
      "get_diagnostic_trouble_codes",
      "get_diagnostic_code_details",
      "list_maintenance_records",
    ],
    task: "Go through this vehicle's fault codes: what each means, whether the latest scan still reports it, repairs already logged for it, and what to check first. Codes point to a circuit or system, not to a broken part. Send anything about brakes, airbags or steering to a workshop.",
  },
];
