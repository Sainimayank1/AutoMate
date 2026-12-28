import {
  BadRequestException,
  type ExecutionContext,
  Injectable,
  NotFoundException,
  type Type,
} from "@nestjs/common";
import { METHOD_METADATA } from "@nestjs/common/constants";
import { RequestMethod } from "@nestjs/common/enums";
import { ModuleRef } from "@nestjs/core";
import type { Request } from "express";
import { from, lastValueFrom } from "rxjs";

import { currentRequest } from "@/common/current-request";
import { type CallsRouter, USES_ROUTING } from "@/common/decorators/uses-routing.decorator";
import { vehicleScopeOf } from "@/common/vehicle-scope";
import type { AuthUser } from "@/modules/auth/auth.types";
import { VEHICLE_ACCESS_KEY } from "@/modules/vehicles/access/vehicle-access.decorator";
import { VehicleAccessGuard } from "@/modules/vehicles/access/vehicle-access.guard";
import { VehicleActivityInterceptor } from "@/modules/vehicles/access/vehicle-activity.interceptor";

import type { McpIdentity } from "../auth/mcp-identity";

/** The parts of a request that a route's `@VehicleAccess` rule reads. */
export interface RouteInput {
  params?: Record<string, string>;
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
}
/** What `@RecordOwner()` would give the handler. */
type Owner = Pick<AuthUser, "id">;

/**
 * Runs a REST route's handler for an MCP tool, in process, through the same checks an HTTP request
 * gets: `VehicleAccessGuard` with that route's own rule, the containment of every query to the
 * vehicle, authorship, and the activity line. So a tool can't be more permissive than its route, and
 * a rule changed on the route changes for the tool too.
 *
 * What an HTTP request also gets and this doesn't: the body pipe (tools validate with the same
 * schemas) and per-route rate limits (the connection has its own).
 */
@Injectable()
export class RouteCaller {
  constructor(
    private readonly modules: ModuleRef,
    private readonly guard: VehicleAccessGuard,
    private readonly activity: VehicleActivityInterceptor,
  ) {}

  async call<C extends object, R>(
    identity: McpIdentity,
    controller: Type<C>,
    route: keyof C & string,
    input: RouteInput,
    run: (controller: C, owner: Owner, user: AuthUser) => Promise<R>,
  ): Promise<R> {
    const handler = (controller.prototype as C)[route] as object;
    const callsRouter = Reflect.getMetadata(USES_ROUTING, handler) as CallsRouter | undefined;
    if (callsRouter?.(input.body ?? {})) {
      throw new BadRequestException("Trips on a map route can only be saved in AutoMate itself.");
    }
    const user: AuthUser = { id: identity.userId, sessionId: identity.connectionId };
    const request = {
      id: currentRequest.getStore()?.id,
      method: RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as RequestMethod],
      headers: {},
      params: input.params ?? {},
      query: input.query ?? {},
      body: input.body ?? {},
      user,
    } as unknown as Request;
    const context = {
      getHandler: () => handler,
      getClass: () => controller,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;

    return currentRequest.run(request, async () => {
      await this.guard.canActivate(context);
      const scope = vehicleScopeOf(request);
      // The web's lists are empty for a vehicle that isn't theirs; an AI would read that as "no
      // expenses", so here it's said.
      if (input.query?.vehicleId && !scope && Reflect.hasMetadata(VEHICLE_ACCESS_KEY, handler)) {
        throw new NotFoundException("Vehicle not found");
      }
      const owner = { id: scope?.ownerId ?? user.id };
      const instance = this.modules.get(controller, { strict: false });
      return lastValueFrom(
        this.activity.intercept(context, { handle: () => from(run(instance, owner, user)) }),
      ) as Promise<R>;
    });
  }
}
