import type { ActivityAction, ActivityArea } from "@automate/shared";
import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  Logger,
  type NestInterceptor,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { from, mergeMap, type Observable } from "rxjs";

import { vehicleScopeOf } from "@/common/vehicle-scope";
import type { AuthUser } from "@/modules/auth/auth.types";

import { VEHICLE_ACCESS_KEY, type VehicleAccessRule } from "./vehicle-access.decorator";
import type { LocatedRequest } from "./vehicle-access.guard";
import { describeRecord } from "./vehicle-access.locators";
import { VehicleActivityService } from "./vehicle-activity.service";

/** One history line per successful write on a `@VehicleAccess` route, whoever made it. */
@Injectable()
export class VehicleActivityInterceptor implements NestInterceptor {
  private readonly logger = new Logger(VehicleActivityInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly activity: VehicleActivityService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const rule = this.reflector.get<VehicleAccessRule | undefined>(
      VEHICLE_ACCESS_KEY,
      context.getHandler(),
    );
    const request = context.switchToHttp().getRequest<LocatedRequest>();
    if (!rule || rule.log === false || request.method === "GET") return next.handle();
    return next
      .handle()
      .pipe(
        mergeMap((answer: unknown) => from(this.record(rule, request, answer).then(() => answer))),
      );
  }

  /** The write is already saved: a history line that fails is logged, never the user's error. */
  private async record(rule: VehicleAccessRule, request: LocatedRequest, answer: unknown) {
    const result = (answer ?? {}) as { id?: string; vehicleId?: string };
    // An expense split between the user's own vehicles names its first vehicle in the answer.
    const vehicleId = vehicleScopeOf(request)?.vehicleId ?? result.vehicleId;
    if (!vehicleId) return;
    const { record } = request.accessTarget ?? {};
    const area = rule.permission.split(".")[0] as ActivityArea;
    const action = this.action(
      rule,
      request.method,
      !!record,
      // `POST /trips/bulk` deletes trips or moves them to another type.
      (request.body as { action?: string } | undefined)?.action === "category",
    );
    const said = describeRecord(answer);
    try {
      await this.activity.record({
        vehicleId,
        actorId: (request.user as AuthUser).id,
        action,
        area,
        recordId: record?.id ?? result.id ?? null,
        subject: said.subject ?? record?.subject ?? null,
        amount: said.amount ?? record?.amount ?? null,
      });
    } catch (error) {
      this.logger.error({ err: error, vehicleId }, "Couldn't add to the vehicle's history");
    }
  }

  private action(
    rule: VehicleAccessRule,
    method: string,
    stored: boolean,
    changesType: boolean,
  ): ActivityAction {
    if (rule.log) return changesType ? "updated" : rule.log;
    if (method === "DELETE") return "deleted";
    return method === "POST" && !stored && rule.permission !== "vehicle.update"
      ? "created"
      : "updated";
  }
}
