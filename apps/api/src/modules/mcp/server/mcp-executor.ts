import { ErrorCode } from "@automate/shared";
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { toErrorShape } from "@/common/filters/all-exceptions.filter";
import { Paginated } from "@/common/pagination/paginated";
import type { Env } from "@/config/env.validation";

import type { McpIdentity } from "../auth/mcp-identity";
import type { CallRoute, McpTool } from "./mcp-tool";
import { RouteCaller } from "./route-caller";

export interface ToolSuccess {
  success: true;
  data: unknown;
  /** On lists: page, page size and totals. */
  meta?: unknown;
}
export interface ToolFailure {
  success: false;
  error: { code: string; message: string; details?: unknown };
}
export type ToolOutcome = ToolSuccess | ToolFailure;

/** Signed links to private files, and what identifies other people: no tool needs them. */
const PRIVATE_KEYS = new Set([
  "photo",
  "avatarUrl",
  "url",
  "thumbnailUrl",
  "email",
  "createdById",
  "updatedById",
]);
const plain = (value: unknown): unknown =>
  value === undefined
    ? null
    : JSON.parse(
        JSON.stringify(value, (key, item: unknown) => (PRIVATE_KEYS.has(key) ? undefined : item)),
      );

class ToolTimeout extends Error {}

/** Runs one tool for one identity: scope, timeout, safe errors, and a log line without contents. */
@Injectable()
export class McpExecutor {
  private readonly logger = new Logger(McpExecutor.name);
  private readonly timeoutMs: number;

  constructor(
    config: ConfigService<Env, true>,
    private readonly routes: RouteCaller,
  ) {
    this.timeoutMs = config.get("MCP_REQUEST_TIMEOUT_MS", { infer: true });
  }

  /** `args` are the tool's own, already parsed by its input schema. */
  execute(identity: McpIdentity, tool: McpTool, args: unknown): Promise<ToolOutcome> {
    return this.guarded(identity, tool, args, tool.kind, (call) => tool.run(args, call));
  }

  /** The question to ask first, once the record is known to be there and theirs to see. */
  question(identity: McpIdentity, tool: McpTool, args: unknown): Promise<ToolOutcome> {
    return this.guarded(identity, tool, args, "confirm", (call) => tool.confirm!(args, call));
  }

  private async guarded(
    identity: McpIdentity,
    tool: McpTool,
    args: unknown,
    kind: string,
    run: (call: CallRoute) => Promise<unknown>,
  ): Promise<ToolOutcome> {
    const started = performance.now();
    const outcome = identity.scopes.includes(tool.scope)
      ? await this.outcomeOf(
          tool,
          run((...route) => this.routes.call(identity, ...route)),
        )
      : failure(ErrorCode.FORBIDDEN, `This connection wasn't given ${tool.scope}.`);
    // Who, what and how it went. Never the arguments or the answer: they're the user's records.
    const vehicleId = (args as { vehicleId?: unknown }).vehicleId;
    this.logger.log(
      {
        tool: tool.name,
        kind,
        outcome: outcome.success ? "ok" : outcome.error.code,
        durationMs: Math.round(performance.now() - started),
        connectionId: identity.connectionId,
        userId: identity.userId,
        ...(typeof vehicleId === "string" && { vehicleId }),
      },
      "MCP tool call",
    );
    return outcome;
  }

  private async outcomeOf(tool: McpTool, work: Promise<unknown>): Promise<ToolOutcome> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new ToolTimeout()), this.timeoutMs);
    });
    try {
      const result = await Promise.race([work, timeout]);
      return result instanceof Paginated
        ? { success: true, data: plain(result.items), meta: result.meta }
        : { success: true, data: plain(result) };
    } catch (error) {
      if (error instanceof ToolTimeout) {
        // shortcut: the query itself isn't cancelled, add a statement timeout if this shows up in logs.
        work.catch(() => undefined);
        return failure(
          "TIMEOUT",
          tool.kind === "read"
            ? "This took too long. Ask for less, or try again."
            : "This took too long and may still be saved. Check before trying again.",
        );
      }
      const { status, code, message, details } = toErrorShape(error);
      if (status >= 500 && status !== 503) {
        this.logger.error({ err: error, tool: tool.name }, "MCP tool failed");
      }
      return failure(code, message, details);
    } finally {
      clearTimeout(timer);
    }
  }
}

export const failure = (code: string, message: string, details?: unknown): ToolFailure => ({
  success: false,
  error: { code, message, ...(Array.isArray(details) && details.length > 0 && { details }) },
});
