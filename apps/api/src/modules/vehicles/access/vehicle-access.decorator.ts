import type { VehiclePermission } from "@automate/shared";
import {
  applyDecorators,
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
} from "@nestjs/common";
import { ApiForbiddenResponse } from "@nestjs/swagger";
import type { Request } from "express";

import { ERROR_RESPONSE_SCHEMA } from "@/common/decorators/api-response.decorators";
import { vehicleScopeOf } from "@/common/vehicle-scope";
import type { AuthUser } from "@/modules/auth/auth.types";

import { inPath, type Locate } from "./vehicle-access.locators";

export interface VehicleAccessRule {
  permission: VehiclePermission;
  locate: Locate;
  /**
   * The history line a successful write leaves: worked out from the method and permission, or
   * given here when the method says otherwise (a DELETE of part of a record), or none (previews,
   * uploads).
   */
  log?: "updated" | "deleted" | false;
}

export const VEHICLE_ACCESS_KEY = "vehicleAccess";

/**
 * Opens a route to the people a vehicle is shared with, when their role has the permission. Use
 * `@RecordOwner()` for the service's `userId` with it. A route without this decorator only ever
 * reaches the signed-in user's own vehicles.
 */
export const VehicleAccess = (
  permission: VehiclePermission,
  locate: Locate = inPath(),
  options: Pick<VehicleAccessRule, "log"> = {},
) =>
  applyDecorators(
    SetMetadata(VEHICLE_ACCESS_KEY, {
      permission,
      locate,
      ...options,
    } satisfies VehicleAccessRule),
    ApiForbiddenResponse({
      description: "Your role on this shared vehicle doesn't allow it",
      schema: ERROR_RESPONSE_SCHEMA,
    }),
  );

/**
 * The account the request's records belong to: the vehicle's owner once `VehicleAccessGuard` let a
 * member in, otherwise the signed-in user. Who did it is stamped by PrismaService.
 */
export const RecordOwner = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Pick<AuthUser, "id"> => {
    const request = context.switchToHttp().getRequest<Request>();
    return { id: vehicleScopeOf(request)?.ownerId ?? (request.user as AuthUser).id };
  },
);
