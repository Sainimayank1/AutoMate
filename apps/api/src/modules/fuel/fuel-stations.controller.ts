import type {
  FuelStationDetails,
  StationFillUp,
  StationRanking,
  StationsSummary,
} from "@automate/shared";
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";

import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from "@/common/decorators/api-response.decorators";
import type { Paginated } from "@/common/pagination/paginated";
import type { AuthUser } from "@/modules/auth/auth.types";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";

import {
  FuelFiltersDto,
  FuelLocationQueryDto,
  StationListQueryDto,
  StationNameDto,
} from "./dto/fuel-entry.dto";
import {
  FUEL_STATION_DETAILS_SCHEMA,
  STATION_FILL_UP_SCHEMA,
  STATION_RANKING_SCHEMA,
  STATIONS_SUMMARY_SCHEMA,
} from "./fuel.constants";
import { FuelStationsService } from "./fuel-stations.service";

/** The user's own petrol pumps, from the fill-ups they linked. Never anyone else's. */
@ApiTags("fuel")
@ApiBearerAuth()
@Controller("fuel-stations")
export class FuelStationsController {
  constructor(private readonly stations: FuelStationsService) {}

  @Get()
  @ApiOperation({ summary: "Your stations ranked, with their figures, filtered like the map" })
  @ApiEnvelopeResponse(STATION_RANKING_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  list(
    @CurrentUser() user: AuthUser,
    @Query() query: StationListQueryDto,
  ): Promise<Paginated<StationRanking>> {
    return this.stations.list(user.id, query);
  }

  // Before ":id", which would take "summary" for an id.
  @Get("summary")
  @ApiOperation({ summary: "Your stations together, and how many fill-ups have a station" })
  @ApiEnvelopeResponse(STATIONS_SUMMARY_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  summary(@CurrentUser() user: AuthUser, @Query() query: FuelFiltersDto): Promise<StationsSummary> {
    return this.stations.summary(user.id, query);
  }

  @Get(":id")
  @ApiOperation({ summary: "A station with its visits, spending and fuel, filtered like the map" })
  @ApiEnvelopeResponse(FUEL_STATION_DETAILS_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  details(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: FuelFiltersDto,
  ): Promise<FuelStationDetails> {
    return this.stations.details(user.id, id, query);
  }

  @Get(":id/fill-ups")
  @ApiOperation({ summary: "A station's fill-ups, newest first, a page at a time" })
  @ApiEnvelopeResponse(STATION_FILL_UP_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  fillUps(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: FuelLocationQueryDto,
  ): Promise<Paginated<StationFillUp>> {
    return this.stations.fillUps(user.id, id, query);
  }

  @Patch(":id")
  @ApiOperation({ summary: "Rename a station (its fill-ups and their expenses follow)" })
  @ApiEnvelopeResponse(FUEL_STATION_DETAILS_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  rename(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: StationNameDto,
  ): Promise<FuelStationDetails> {
    return this.stations.rename(user.id, id, body.name);
  }
}
