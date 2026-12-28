import type { McpScope } from "@automate/shared";
import type { Type } from "@nestjs/common";
import { z } from "zod";

import type { AuthUser } from "@/modules/auth/auth.types";

import type { RouteInput } from "./route-caller";

/** Calls a REST route's handler as the connected user (`RouteCaller`). */
export type CallRoute = <C extends object, R>(
  controller: Type<C>,
  route: keyof C & string,
  input: RouteInput,
  run: (controller: C, owner: Pick<AuthUser, "id">, user: AuthUser) => Promise<R>,
) => Promise<R>;

export interface McpTool<Input extends z.ZodType = z.ZodType> {
  name: string;
  title: string;
  /** For the model: what it does, when to use it, and units. */
  description: string;
  scope: McpScope;
  kind: "read" | "create" | "update" | "delete";
  input: Input;
  run: (args: z.output<Input>, call: CallRoute) => Promise<unknown>;
  /**
   * The question a person must say yes to first: every delete has one, and whatever gives or takes
   * away access. It reads the record, so it also checks that the user may see it.
   */
  confirm?: (args: z.output<Input>, call: CallRoute) => Promise<string>;
}

/** Keeps `args` typed from `input` while the registry holds tools of every shape. */
export const defineTool = <Input extends z.ZodType>(tool: McpTool<Input>) =>
  tool as unknown as McpTool;

// ---- input fields several tools share

export const vehicleId = z.uuid().describe("The vehicle's id, from list_vehicles");
export const recordId = (what: string) => z.uuid().describe(`The ${what}'s id`);
export const createId = z
  .uuid()
  .optional()
  .describe("A new UUID you choose. Send the same one when retrying, so it's saved only once");
/** The REST API's `If-Match`: refuses the change when the record moved on. */
export const expectedUpdatedAt = z.iso
  .datetime()
  .optional()
  .describe("The record's updatedAt as you last read it. The change is refused if it's newer now");
export const asDate = (value: string | undefined) => (value ? new Date(value) : undefined);
