import type { FuelEntry, FuelSummary, StationCandidates } from "@automate/shared";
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
  Put,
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
import { ofRecord } from "@/modules/vehicles/access/vehicle-access.locators";

import {
  CreateFuelEntryDto,
  FuelEntryListQueryDto,
  FuelStationLinkDto,
  StationCandidatesQueryDto,
  UpdateFuelEntryDto,
} from "./dto/fuel-entry.dto";
import {
  FUEL_ENTRY_SCHEMA,
  FUEL_SUMMARY_SCHEMA,
  STATION_CANDIDATES_SCHEMA,
} from "./fuel.constants";
import { FuelService } from "./fuel.service";
import { FuelStationsService } from "./fuel-stations.service";
import { SearchesStations } from "./station-search.throttler";

@ApiTags("fuel")
@ApiBearerAuth()
@Controller("vehicles/:vehicleId")
export class FuelController {
  constructor(
    private readonly fuel: FuelService,
    private readonly stations: FuelStationsService,
  ) {}

  @Get("fuel-entries")
  @VehicleAccess("fuel.read")
  @ApiOperation({
    summary: "A vehicle's fill-ups, newest first, with mileage per full tank, a page at a time",
  })
  @ApiEnvelopeResponse(FUEL_ENTRY_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  list(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Query() query: FuelEntryListQueryDto,
  ): Promise<Paginated<FuelEntry>> {
    return this.fuel.list(user.id, vehicleId, query);
  }

  @Get("fuel-summary")
  @VehicleAccess("fuel.read")
  @ApiOperation({ summary: "Mileage, spend and price figures for a vehicle" })
  @ApiEnvelopeResponse(FUEL_SUMMARY_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  summary(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
  ): Promise<FuelSummary> {
    return this.fuel.summary(user.id, vehicleId);
  }

  @Get("fuel-entries/:id")
  @VehicleAccess("fuel.read", ofRecord("fuelEntry"))
  @ApiOperation({ summary: "One fill-up" })
  @ApiEnvelopeResponse(FUEL_ENTRY_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  get(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<FuelEntry> {
    return this.fuel.get(user.id, vehicleId, id);
  }

  @Post("fuel-entries")
  @VehicleAccess("fuel.create")
  @ApiOperation({ summary: "Log a fill-up (raises the vehicle's odometer if newer)" })
  @ApiEnvelopeResponse(FUEL_ENTRY_SCHEMA, { status: HttpStatus.CREATED })
  @ApiErrorResponses(400, 401, 404, 409)
  create(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Body() body: CreateFuelEntryDto,
  ): Promise<FuelEntry> {
    return this.fuel.create(user.id, vehicleId, body);
  }

  @Patch("fuel-entries/:id")
  @VehicleAccess("fuel.update", ofRecord("fuelEntry"))
  @Preconditioned()
  @ApiOperation({ summary: "Update a fill-up (send only the fields that change)" })
  @ApiEnvelopeResponse(FUEL_ENTRY_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  update(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: UpdateFuelEntryDto,
    @IfMatch() expected: Date | undefined,
  ): Promise<FuelEntry> {
    return this.fuel.update(user.id, vehicleId, id, body, expected);
  }

  /** POST: it may call the provider (rate-limited), and the fill-up's position stays server-side. */
  @Post("fuel-entries/:id/station-candidates")
  @VehicleAccess("fuel.update", ofRecord("fuelEntry"), { log: false })
  @HttpCode(HttpStatus.OK)
  @SearchesStations()
  @ApiOperation({
    summary:
      "Stations that may be where a fill-up was bought: yours nearby, plus OpenStreetMap's if asked",
  })
  @ApiEnvelopeResponse(STATION_CANDIDATES_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409, 503)
  stationCandidates(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: StationCandidatesQueryDto,
  ): Promise<StationCandidates> {
    return this.stations.candidates(user.id, vehicleId, id, body);
  }

  @Put("fuel-entries/:id/station")
  @VehicleAccess("fuel.update", ofRecord("fuelEntry"))
  @ApiOperation({
    summary:
      "Link the station a fill-up was bought at (one of yours, an OpenStreetMap pump or a name)",
  })
  @ApiEnvelopeResponse(FUEL_ENTRY_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  setStation(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: FuelStationLinkDto,
  ): Promise<FuelEntry> {
    return this.fuel.setStation(user.id, vehicleId, id, body);
  }

  @Delete("fuel-entries/:id/station")
  @VehicleAccess("fuel.update", ofRecord("fuelEntry"), { log: "updated" })
  @ApiOperation({ summary: "Remove a fill-up's station link (the fill-up stays)" })
  @ApiEnvelopeResponse(FUEL_ENTRY_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  removeStation(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<FuelEntry> {
    return this.fuel.setStation(user.id, vehicleId, id, null);
  }

  @Delete("fuel-entries/:id")
  @VehicleAccess("fuel.delete", ofRecord("fuelEntry"))
  @Preconditioned()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Delete a fill-up" })
  @ApiErrorResponses(400, 401, 404)
  remove(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @IfMatch() expected: Date | undefined,
  ): Promise<void> {
    return this.fuel.remove(user.id, vehicleId, id, expected);
  }
}
