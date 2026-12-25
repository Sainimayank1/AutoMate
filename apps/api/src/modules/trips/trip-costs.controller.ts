import type { TripCost, TripCostsSummary, TripFuelEntry, TripSpending } from "@automate/shared";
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
import type { Paginated } from "@/common/pagination/paginated";
import { IfMatch, Preconditioned } from "@/common/sync/preconditions";
import { RecordOwner, VehicleAccess } from "@/modules/vehicles/access/vehicle-access.decorator";
import { inQuery, ofRecord } from "@/modules/vehicles/access/vehicle-access.locators";

import {
  CreateTripCostDto,
  LinkFuelEntryDto,
  TripCategoryListQueryDto,
  TripCostListQueryDto,
  TripCostSummaryQueryDto,
  UpdateTripCostDto,
} from "./dto/trips.dto";
import { TripCostsService } from "./trip-costs.service";
import {
  TRIP_COST_SCHEMA,
  TRIP_COSTS_SUMMARY_SCHEMA,
  TRIP_FUEL_ENTRY_SCHEMA,
  TRIP_SPENDING_SCHEMA,
} from "./trips.constants";

const COSTS = "trips/:tripId/costs";
const FUEL = "trips/:tripId/fuel-entries";

@ApiTags("trips")
@ApiBearerAuth()
@Controller()
export class TripCostsController {
  constructor(private readonly costs: TripCostsService) {}

  @Get("trip-costs")
  @VehicleAccess("trips.read", inQuery)
  @ApiOperation({ summary: "Trip costs across trips by their date, newest first" })
  @ApiEnvelopeResponse(TRIP_COST_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  across(
    @RecordOwner() user: { id: string },
    @Query() query: TripCostListQueryDto,
  ): Promise<Paginated<TripCost>> {
    return this.costs.across(user.id, query);
  }

  @Get("trip-costs/summary")
  @VehicleAccess("trips.read", inQuery)
  @ApiOperation({ summary: "Actual trip costs in a period by category (linked fuel included)" })
  @ApiEnvelopeResponse(TRIP_COSTS_SUMMARY_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  summary(
    @RecordOwner() user: { id: string },
    @Query() query: TripCostSummaryQueryDto,
  ): Promise<TripCostsSummary> {
    return this.costs.summary(user.id, query);
  }

  @Get("trip-costs/:id")
  @VehicleAccess("trips.read", ofRecord("tripCost"))
  @ApiOperation({ summary: "A trip cost (with its trip)" })
  @ApiEnvelopeResponse(TRIP_COST_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  one(
    @RecordOwner() user: { id: string },
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<TripCost> {
    return this.costs.get(user.id, id);
  }

  @Get(COSTS)
  @VehicleAccess("trips.read", ofRecord("trip", "tripId"))
  @ApiOperation({ summary: "A trip's costs, newest first" })
  @ApiEnvelopeResponse(TRIP_COST_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  list(
    @RecordOwner() user: { id: string },
    @Param("tripId", ParseUUIDPipe) tripId: string,
    @Query() query: TripCategoryListQueryDto,
  ): Promise<Paginated<TripCost>> {
    return this.costs.list(user.id, tripId, query);
  }

  @Post(COSTS)
  @VehicleAccess("trips.update", ofRecord("trip", "tripId"))
  @ApiOperation({ summary: "Add a cost (toll, parking and other also become expenses)" })
  @ApiEnvelopeResponse(TRIP_COST_SCHEMA, { status: HttpStatus.CREATED })
  @ApiErrorResponses(400, 401, 404, 409)
  create(
    @RecordOwner() user: { id: string },
    @Param("tripId", ParseUUIDPipe) tripId: string,
    @Body() body: CreateTripCostDto,
  ): Promise<TripCost> {
    return this.costs.create(user.id, tripId, body);
  }

  @Patch(`${COSTS}/:id`)
  @VehicleAccess("trips.update", ofRecord("trip", "tripId"))
  @Preconditioned()
  @ApiOperation({ summary: "Change a cost (its expense follows)" })
  @ApiEnvelopeResponse(TRIP_COST_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  update(
    @RecordOwner() user: { id: string },
    @Param("tripId", ParseUUIDPipe) tripId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: UpdateTripCostDto,
    @IfMatch() expected: Date | undefined,
  ): Promise<TripCost> {
    return this.costs.update(user.id, tripId, id, body, expected);
  }

  @Delete(`${COSTS}/:id`)
  @VehicleAccess("trips.update", ofRecord("trip", "tripId"), { log: "updated" })
  @Preconditioned()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Delete a cost and its expense" })
  @ApiErrorResponses(400, 401, 404, 409)
  remove(
    @RecordOwner() user: { id: string },
    @Param("tripId", ParseUUIDPipe) tripId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @IfMatch() expected: Date | undefined,
  ): Promise<void> {
    return this.costs.remove(user.id, tripId, id, expected);
  }

  @Get("trips/:tripId/spending")
  @VehicleAccess("trips.read", ofRecord("trip", "tripId"))
  @ApiOperation({ summary: "A trip's actual money and, apart, its fuel estimate" })
  @ApiEnvelopeResponse(TRIP_SPENDING_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  spending(
    @RecordOwner() user: { id: string },
    @Param("tripId", ParseUUIDPipe) tripId: string,
  ): Promise<TripSpending> {
    return this.costs.spending(user.id, tripId);
  }

  @Get(FUEL)
  @VehicleAccess("trips.read", ofRecord("trip", "tripId"))
  @ApiOperation({ summary: "The fill-ups linked to a trip (its actual fuel)" })
  @ApiEnvelopeResponse(TRIP_FUEL_ENTRY_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  fuel(
    @RecordOwner() user: { id: string },
    @Param("tripId", ParseUUIDPipe) tripId: string,
    @Query() query: TripCategoryListQueryDto,
  ): Promise<Paginated<TripFuelEntry>> {
    return this.costs.fuelEntries(user.id, tripId, query);
  }

  @Get("trips/:tripId/fuel-candidates")
  @VehicleAccess("trips.read", ofRecord("trip", "tripId"))
  @ApiOperation({ summary: "The vehicle's fill-ups around the trip that could be linked" })
  @ApiEnvelopeResponse(TRIP_FUEL_ENTRY_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  candidates(
    @RecordOwner() user: { id: string },
    @Param("tripId", ParseUUIDPipe) tripId: string,
    @Query() query: TripCategoryListQueryDto,
  ): Promise<Paginated<TripFuelEntry>> {
    return this.costs.fuelCandidates(user.id, tripId, query);
  }

  @Post(FUEL)
  @VehicleAccess("trips.update", ofRecord("trip", "tripId"))
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Link a fill-up of the same vehicle to the trip" })
  @ApiErrorResponses(400, 401, 404, 409)
  link(
    @RecordOwner() user: { id: string },
    @Param("tripId", ParseUUIDPipe) tripId: string,
    @Body() body: LinkFuelEntryDto,
  ): Promise<void> {
    return this.costs.linkFuel(user.id, tripId, body.fuelEntryId);
  }

  @Delete(`${FUEL}/:fuelEntryId`)
  @VehicleAccess("trips.update", ofRecord("trip", "tripId"), { log: "updated" })
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Unlink a fill-up (it stays in Fuel)" })
  @ApiErrorResponses(400, 401, 404, 409)
  unlink(
    @RecordOwner() user: { id: string },
    @Param("tripId", ParseUUIDPipe) tripId: string,
    @Param("fuelEntryId", ParseUUIDPipe) fuelEntryId: string,
  ): Promise<void> {
    return this.costs.unlinkFuel(user.id, tripId, fuelEntryId);
  }
}
