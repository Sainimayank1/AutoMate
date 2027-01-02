import { Injectable } from "@nestjs/common";

import { analyticsTools } from "../tools/analytics.tools";
import { diagnosticsTools } from "../tools/diagnostics.tools";
import { documentTools } from "../tools/document.tools";
import { expenseTools } from "../tools/expense.tools";
import { financeTools } from "../tools/finance.tools";
import { fuelTools } from "../tools/fuel.tools";
import { maintenanceTools } from "../tools/maintenance.tools";
import { reminderTools } from "../tools/reminder.tools";
import { sharingTools } from "../tools/sharing.tools";
import { tripTools } from "../tools/trip.tools";
import { tripPlanTools } from "../tools/trip-plan.tools";
import { upkeepTools } from "../tools/upkeep.tools";
import { vehicleTools } from "../tools/vehicle.tools";
import type { McpTool } from "./mcp-tool";

/** Every tool, by name. A new domain adds its file here and nothing else changes. */
@Injectable()
export class McpToolRegistry {
  readonly tools: readonly McpTool[] = [
    ...vehicleTools,
    ...sharingTools,
    ...fuelTools,
    ...expenseTools,
    ...financeTools,
    ...maintenanceTools,
    ...upkeepTools,
    ...tripTools,
    ...tripPlanTools,
    ...documentTools,
    ...diagnosticsTools,
    ...analyticsTools,
    ...reminderTools,
  ];
  private readonly byName = new Map(this.tools.map((tool) => [tool.name, tool]));

  constructor() {
    if (this.byName.size !== this.tools.length) throw new Error("Two MCP tools share a name");
    const silent = this.tools.find((tool) => tool.kind === "delete" && !tool.confirm);
    if (silent) throw new Error(`${silent.name} deletes without asking`);
  }

  find(name: unknown): McpTool | undefined {
    return typeof name === "string" ? this.byName.get(name) : undefined;
  }
}
