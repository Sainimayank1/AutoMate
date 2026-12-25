import { canOnVehicle, type VehiclePermission } from "@automate/shared";
import { type CanActivate, type ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";

import { setVehicleScope } from "@/common/vehicle-scope";
import { PrismaService } from "@/database/prisma.service";
import type { AuthUser } from "@/modules/auth/auth.types";

import { VEHICLE_ACCESS_KEY, type VehicleAccessRule } from "./vehicle-access.decorator";
import type { AccessTarget } from "./vehicle-access.locators";
import { roleRefuses, VehicleAccessService } from "./vehicle-access.service";

export type LocatedRequest = Request & { accessTarget?: AccessTarget };

/**
 * The one place a role is checked for a route (global, after JwtAuthGuard). It finds the vehicle
 * the request is about and the user's role on it. No role, or no single vehicle: nothing is set and
 * the service looks among the user's own records only, so a stranger gets the usual 404.
 */
@Injectable()
export class VehicleAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
    private readonly access: VehicleAccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const rule = this.reflector.get<VehicleAccessRule | undefined>(
      VEHICLE_ACCESS_KEY,
      context.getHandler(),
    );
    const request = context.switchToHttp().getRequest<LocatedRequest>();
    const user = request.user as AuthUser | undefined;
    if (!rule || !user) return true;
    const target = await rule.locate(request, this.prisma);
    const scope = target && (await this.access.scope(user.id, target.vehicleId));
    if (!scope) return true;
    const permission = target.area
      ? (rule.permission.replace("vehicle", target.area) as VehiclePermission)
      : rule.permission;
    const isAuthor = !!target.authors && target.authors.every((author) => author === user.id);
    if (!canOnVehicle(scope.role, permission, isAuthor)) throw roleRefuses(scope.role);
    setVehicleScope(request, scope);
    request.accessTarget = target;
    return true;
  }
}
