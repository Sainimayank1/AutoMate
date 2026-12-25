import { canOnVehicle, type VehiclePermission, type VehicleRole } from "@automate/shared";
import type { Request } from "express";

import type { AuthUser } from "@/modules/auth/auth.types";

import { currentRequest } from "./current-request";

/**
 * The vehicle a request is about and what the signed-in user is to it, set by `VehicleAccessGuard`
 * once their role allows the route (docs/architecture/vehicle-sharing.md §2).
 */
export interface VehicleScope {
  vehicleId: string;
  /** `vehicles.user_id`: the account every record of the vehicle belongs to. */
  ownerId: string;
  role: VehicleRole;
}

type ScopedRequest = Request & { vehicleScope?: VehicleScope };

export function setVehicleScope(request: Request, scope: VehicleScope): void {
  (request as ScopedRequest).vehicleScope = scope;
}

export const vehicleScopeOf = (request: Request): VehicleScope | undefined =>
  (request as ScopedRequest).vehicleScope;

/** The signed-in user of the request being served; undefined in jobs, scripts and public routes. */
export function currentActorId(): string | undefined {
  const user = currentRequest.getStore()?.user as AuthUser | undefined;
  return user?.id;
}

/** The scope, only when the signed-in user is acting on someone else's vehicle. */
export function guestScope(): VehicleScope | undefined {
  const request = currentRequest.getStore();
  const scope = request && vehicleScopeOf(request);
  return scope && scope.ownerId !== currentActorId() ? scope : undefined;
}

/** For services whose answer mixes areas: whether this part may be shown. Owners see everything. */
export function maySee(permission: VehiclePermission): boolean {
  const scope = guestScope();
  return !scope || canOnVehicle(scope.role, permission);
}
