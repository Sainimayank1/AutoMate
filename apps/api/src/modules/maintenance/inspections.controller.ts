import type { Inspection } from "@automate/shared";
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
  CreateInspectionDto,
  InspectionListQueryDto,
  UpdateInspectionDto,
} from "./dto/maintenance.dto";
import { InspectionsService } from "./inspections.service";
import { INSPECTION_SCHEMA } from "./maintenance.constants";

@ApiTags("maintenance")
@ApiBearerAuth()
@Controller("vehicles/:vehicleId/inspections")
export class InspectionsController {
  constructor(private readonly inspections: InspectionsService) {}

  @Get()
  @VehicleAccess("maintenance.read")
  @ApiOperation({ summary: "A vehicle's inspections, newest first, a page at a time" })
  @ApiEnvelopeResponse(INSPECTION_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  list(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Query() query: InspectionListQueryDto,
  ): Promise<Paginated<Inspection>> {
    return this.inspections.list(user.id, vehicleId, query);
  }

  @Get(":id")
  @VehicleAccess("maintenance.read", ofRecord("inspection"))
  @ApiOperation({ summary: "One inspection with its checklist and follow-ups" })
  @ApiEnvelopeResponse(INSPECTION_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  get(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<Inspection> {
    return this.inspections.get(user.id, vehicleId, id);
  }

  @Post()
  @VehicleAccess("maintenance.create")
  @ApiOperation({ summary: "Record an inspection (the user's own check, or a workshop's)" })
  @ApiEnvelopeResponse(INSPECTION_SCHEMA, { status: HttpStatus.CREATED })
  @ApiErrorResponses(400, 401, 404, 409)
  create(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Body() body: CreateInspectionDto,
  ): Promise<Inspection> {
    return this.inspections.create(user.id, vehicleId, body);
  }

  @Patch(":id")
  @VehicleAccess("maintenance.update", ofRecord("inspection"))
  @Preconditioned()
  @ApiOperation({
    summary: "Change an inspection (items replace the checklist, keeping their ids)",
  })
  @ApiEnvelopeResponse(INSPECTION_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  update(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: UpdateInspectionDto,
    @IfMatch() expected: Date | undefined,
  ): Promise<Inspection> {
    return this.inspections.update(user.id, vehicleId, id, body, expected);
  }

  @Delete(":id")
  @VehicleAccess("maintenance.delete", ofRecord("inspection"))
  @Preconditioned()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Delete an inspection (schedules created from it are kept)" })
  @ApiErrorResponses(400, 401, 404, 409)
  remove(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @IfMatch() expected: Date | undefined,
  ): Promise<void> {
    return this.inspections.remove(user.id, vehicleId, id, expected);
  }
}
