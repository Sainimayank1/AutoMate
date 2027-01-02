import type { Trip, TripPlan } from "@automate/shared";
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";

import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from "@/common/decorators/api-response.decorators";
import { createsRoute, editsRoute, UsesRouting } from "@/common/decorators/uses-routing.decorator";
import type { Paginated } from "@/common/pagination/paginated";
import { IfMatch, Preconditioned } from "@/common/sync/preconditions";
import { RecordOwner, VehicleAccess } from "@/modules/vehicles/access/vehicle-access.decorator";
import { inBody, inQuery, ofRecord } from "@/modules/vehicles/access/vehicle-access.locators";

import {
  CompleteTripPlanDto,
  CreateTripPlanDto,
  TripPlanListQueryDto,
  UpdateTripPlanDto,
} from "./dto/trips.dto";
import { TripPlansService } from "./trip-plans.service";
import { TRIP_PLAN_SCHEMA, TRIP_SCHEMA } from "./trips.constants";

@ApiTags("trips")
@ApiBearerAuth()
@Controller("trip-plans")
export class TripPlansController {
  constructor(private readonly plans: TripPlansService) {}

  @Get()
  @VehicleAccess("trips.read", inQuery)
  @ApiOperation({ summary: "Upcoming plans (soonest first) or cancelled ones, a page at a time" })
  @ApiEnvelopeResponse(TRIP_PLAN_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  list(
    @RecordOwner() user: { id: string },
    @Query() query: TripPlanListQueryDto,
  ): Promise<Paginated<TripPlan>> {
    return this.plans.list(user.id, query);
  }

  @Post()
  @VehicleAccess("trips.create", inBody)
  @UsesRouting(createsRoute)
  @ApiOperation({ summary: "Plan a trip (a retried client id returns the same plan)" })
  @ApiEnvelopeResponse(TRIP_PLAN_SCHEMA, { status: HttpStatus.CREATED })
  @ApiErrorResponses(400, 401, 404, 409, 503)
  create(@RecordOwner() user: { id: string }, @Body() body: CreateTripPlanDto): Promise<TripPlan> {
    return this.plans.create(user.id, body);
  }

  @Get(":id")
  @VehicleAccess("trips.read", ofRecord("trip"))
  @ApiOperation({ summary: "A planned, draft or cancelled trip" })
  @ApiEnvelopeResponse(TRIP_PLAN_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  get(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<TripPlan> {
    return this.plans.get(user.id, id);
  }

  @Patch(":id")
  @VehicleAccess("trips.update", ofRecord("trip"))
  @UsesRouting(editsRoute)
  @ApiOperation({ summary: "Change a plan (merged and re-checked whole)" })
  @ApiEnvelopeResponse(TRIP_PLAN_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409, 503)
  @Preconditioned()
  update(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: UpdateTripPlanDto,
    @IfMatch() expected: Date | undefined,
  ): Promise<TripPlan> {
    return this.plans.update(user.id, id, body, expected);
  }

  @Post(":id/cancel")
  @VehicleAccess("trips.update", ofRecord("trip"))
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Cancel a plan (kept under Cancelled)" })
  @ApiEnvelopeResponse(TRIP_PLAN_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  cancel(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<TripPlan> {
    return this.plans.setCancelled(user.id, id, true);
  }

  @Post(":id/restore")
  @VehicleAccess("trips.update", ofRecord("trip"))
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Make a cancelled plan a plan again" })
  @ApiEnvelopeResponse(TRIP_PLAN_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  restore(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<TripPlan> {
    return this.plans.setCancelled(user.id, id, false);
  }

  @Post(":id/complete")
  @VehicleAccess("trips.update", ofRecord("trip"))
  @UsesRouting(createsRoute)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Mark a plan done: it becomes a trip with what actually happened" })
  @ApiEnvelopeResponse(TRIP_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409, 503)
  complete(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: CompleteTripPlanDto,
  ): Promise<Trip> {
    return this.plans.complete(user.id, id, body);
  }

  @Delete(":id")
  @VehicleAccess("trips.delete", ofRecord("trip"))
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Delete a plan (done trips are deleted from history)" })
  @ApiErrorResponses(400, 401, 404, 409)
  @Preconditioned()
  remove(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
    @IfMatch() expected: Date | undefined,
  ): Promise<void> {
    return this.plans.remove(user.id, id, expected);
  }
}
