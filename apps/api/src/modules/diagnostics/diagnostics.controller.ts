import type { DiagnosticCodeHistory, DiagnosticScan, DiagnosticScanDetail } from "@automate/shared";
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
import { RecordOwner, VehicleAccess } from "@/modules/vehicles/access/vehicle-access.decorator";
import { ofRecord } from "@/modules/vehicles/access/vehicle-access.locators";

import { DiagnosticScansService } from "./diagnostic-scans.service";
import {
  DIAGNOSTIC_CODE_SCHEMA,
  DIAGNOSTIC_SCAN_DETAIL_SCHEMA,
  DIAGNOSTIC_SCAN_SCHEMA,
} from "./diagnostics.constants";
import {
  CreateDiagnosticScanDto,
  DiagnosticCodeListQueryDto,
  DiagnosticScanListQueryDto,
  UpdateDiagnosticScanDto,
} from "./dto/diagnostics.dto";

/** Saved fault code scans and the codes they reported. The car itself is read on the device. */
@ApiTags("diagnostics")
@ApiBearerAuth()
@Controller("vehicles/:vehicleId")
export class DiagnosticsController {
  constructor(private readonly scans: DiagnosticScansService) {}

  @Get("diagnostic-scans")
  @VehicleAccess("diagnostics.read")
  @ApiOperation({ summary: "A vehicle's saved scans, newest first, a page at a time" })
  @ApiEnvelopeResponse(DIAGNOSTIC_SCAN_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  list(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Query() query: DiagnosticScanListQueryDto,
  ): Promise<Paginated<DiagnosticScan>> {
    return this.scans.list(user.id, vehicleId, query);
  }

  @Get("diagnostic-scans/:id")
  @VehicleAccess("diagnostics.read", ofRecord("diagnosticScan"))
  @ApiOperation({ summary: "One scan, compared with the previous one" })
  @ApiEnvelopeResponse(DIAGNOSTIC_SCAN_DETAIL_SCHEMA)
  @ApiErrorResponses(400, 401, 404)
  get(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<DiagnosticScanDetail> {
    return this.scans.get(user.id, vehicleId, id);
  }

  @Post("diagnostic-scans")
  @VehicleAccess("diagnostics.create")
  @ApiOperation({ summary: "Save a scan read from a real adapter (never the simulator)" })
  @ApiEnvelopeResponse(DIAGNOSTIC_SCAN_DETAIL_SCHEMA, { status: HttpStatus.CREATED })
  @ApiErrorResponses(400, 401, 404, 409)
  create(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Body() body: CreateDiagnosticScanDto,
  ): Promise<DiagnosticScanDetail> {
    return this.scans.create(user.id, vehicleId, body);
  }

  @Patch("diagnostic-scans/:id")
  @VehicleAccess("diagnostics.update", ofRecord("diagnosticScan"))
  @ApiOperation({ summary: "Change a scan's notes (what the car reported stays as read)" })
  @ApiEnvelopeResponse(DIAGNOSTIC_SCAN_DETAIL_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  update(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: UpdateDiagnosticScanDto,
  ): Promise<DiagnosticScanDetail> {
    return this.scans.update(user.id, vehicleId, id, body);
  }

  @Delete("diagnostic-scans/:id")
  @VehicleAccess("diagnostics.delete", ofRecord("diagnosticScan"))
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Delete a saved scan" })
  @ApiErrorResponses(400, 401, 404, 409)
  remove(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.scans.remove(user.id, vehicleId, id);
  }

  @Get("diagnostic-codes")
  @VehicleAccess("diagnostics.read")
  @ApiOperation({
    summary: "Every code the vehicle's scans reported: first and last seen, how often, recurring",
  })
  @ApiEnvelopeResponse(DIAGNOSTIC_CODE_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  codes(
    @RecordOwner() user: { id: string },
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Query() query: DiagnosticCodeListQueryDto,
  ): Promise<Paginated<DiagnosticCodeHistory>> {
    return this.scans.codes(user.id, vehicleId, query);
  }
}
