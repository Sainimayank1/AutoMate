import type { ServiceRecord, ServiceRecordSummary } from "@automate/shared";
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
import { ofRecord } from "@/modules/vehicles/access/vehicle-access.locators";

import {
  CreateServiceRecordDto,
  ServiceRecordFiltersDto,
  ServiceRecordListQueryDto,
  UpdateServiceRecordDto,
} from "./dto/maintenance.dto";
import { RECORD_SUMMARY_SCHEMA, SERVICE_RECORD_SCHEMA } from "./maintenance.constants";
import { ServiceRecordsService } from "./service-records.service";

const RECORDS = "vehicles/:vehicleId/service-records";

@ApiTags("maintenance")
@ApiBearerAuth()
@Controller()
export class ServiceRecordsController {
  constructor(private readonly records: ServiceRecordsService) {}

  @Get(RECORDS)
  @VehicleAccess("maintenance.read")
  @ApiOperation({
    summary: "A vehicle's service and repair records, newest first, a page at a time",
  })
  @ApiEnvelopeResponse(SERVICE_RECORD_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  list(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Query() query: ServiceRecordListQueryDto,
  ): Promise<Paginated<ServiceRecord>> {
    return this.records.list(user.id, vehicleId, query);
  }

  // Declared before `:id` so "summary" is never read as an id.
  @Get(`${RECORDS}/summary`)
  @VehicleAccess("maintenance.read")
  @ApiOperation({ summary: "How many records match the history filters, and their total" })
  @ApiEnvelopeResponse(RECORD_SUMMARY_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  summary(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Query() query: ServiceRecordFiltersDto,
  ): Promise<ServiceRecordSummary> {
    return this.records.summary(user.id, vehicleId, query);
  }

  @Get(`${RECORDS}/:id`)
  @VehicleAccess("maintenance.read", ofRecord("serviceRecord"))
  @ApiOperation({ summary: "One service record with its items and linked expense" })
  @ApiEnvelopeResponse(SERVICE_RECORD_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  get(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<ServiceRecord> {
    return this.records.get(user.id, vehicleId, id);
  }

  @Post(RECORDS)
  @VehicleAccess("maintenance.create")
  @ApiOperation({
    summary: "Log a service or repair (completes schedules, adds its expense, raises the odometer)",
  })
  @ApiEnvelopeResponse(SERVICE_RECORD_SCHEMA, { status: HttpStatus.CREATED })
  @ApiErrorResponses(400, 401, 404, 409)
  create(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Body() body: CreateServiceRecordDto,
  ): Promise<ServiceRecord> {
    return this.records.create(user.id, vehicleId, body);
  }

  @Patch(`${RECORDS}/:id`)
  @VehicleAccess("maintenance.update", ofRecord("serviceRecord"))
  @Preconditioned()
  @ApiOperation({
    summary: "Change a service record (null clears a field; items replace the list)",
  })
  @ApiEnvelopeResponse(SERVICE_RECORD_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  update(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: UpdateServiceRecordDto,
    @IfMatch() expected: Date | undefined,
  ): Promise<ServiceRecord> {
    return this.records.update(user.id, vehicleId, id, body, expected);
  }

  @Delete(`${RECORDS}/:id`)
  @VehicleAccess("maintenance.delete", ofRecord("serviceRecord"))
  @Preconditioned()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Delete a service record and its expense" })
  @ApiErrorResponses(400, 401, 404, 409)
  remove(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @IfMatch() expected: Date | undefined,
  ): Promise<void> {
    return this.records.remove(user.id, vehicleId, id, expected);
  }
}
