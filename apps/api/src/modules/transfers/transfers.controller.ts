import { MEMBER_ROLES, type VehicleTransfer } from "@automate/shared";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from "@nestjs/common";
import type { ApiResponseSchemaHost } from "@nestjs/swagger";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";

import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from "@/common/decorators/api-response.decorators";
import type { Paginated } from "@/common/pagination/paginated";
import type { AuthUser } from "@/modules/auth/auth.types";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";

import { CreateTransferDto, TransferDecisionDto, TransferListQueryDto } from "./dto/transfers.dto";
import { TransfersService } from "./transfers.service";

/** OpenAPI shape of `VehicleTransfer` (@automate/shared). */
const TRANSFER_SCHEMA: ApiResponseSchemaHost["schema"] = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    direction: { type: "string", enum: ["incoming", "outgoing"] },
    vehicleName: { type: "string", example: "Maruti Suzuki Victoris LXI" },
    registrationNumber: { type: "string", example: "HR26EV4821" },
    otherParty: {
      type: "object",
      properties: {
        name: { type: "string", nullable: true },
        email: { type: "string", format: "email" },
      },
    },
    status: {
      type: "string",
      enum: ["PENDING", "ACCEPTED", "DECLINED", "CANCELLED", "EXPIRED"],
    },
    expiresAt: { type: "string", format: "date-time" },
    decidedAt: { type: "string", format: "date-time", nullable: true },
    createdAt: { type: "string", format: "date-time" },
    keepAccessAs: {
      type: "string",
      enum: [...MEMBER_ROLES],
      nullable: true,
      description: "The role the sender keeps once accepted; null: none",
    },
    membersKept: { type: "integer", description: "Other people who keep their access" },
    vehicleId: { type: "string", format: "uuid", nullable: true },
    code: {
      type: "string",
      nullable: true,
      description: "The one-time acceptance code, only when the offer is created",
      example: "K7MXQ4PA",
    },
  },
};

/** Moving a vehicle, with all its records, to another AutoMate account (not the RC). */
@ApiTags("vehicles")
@ApiBearerAuth()
@Controller("vehicle-transfers")
export class TransfersController {
  constructor(private readonly transfers: TransfersService) {}

  @Get()
  @ApiOperation({ summary: "Transfers to you (incoming) or from you (outgoing), newest first" })
  @ApiEnvelopeResponse(TRANSFER_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401)
  list(
    @CurrentUser() user: AuthUser,
    @Query() query: TransferListQueryDto,
  ): Promise<Paginated<VehicleTransfer>> {
    return this.transfers.list(user.id, query);
  }

  @Post()
  @ApiOperation({
    summary:
      "Offer a vehicle to an email address and get its one-time code (the same answer whether it has an account)",
  })
  @ApiEnvelopeResponse(TRANSFER_SCHEMA, { status: 201 })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  create(@CurrentUser() user: AuthUser, @Body() body: CreateTransferDto): Promise<VehicleTransfer> {
    return this.transfers.create(user.id, body);
  }

  @Post(":id/accept")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Take the vehicle with all its records and files (needs the sender's code)",
  })
  @ApiEnvelopeResponse(TRANSFER_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  accept(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: TransferDecisionDto,
  ): Promise<VehicleTransfer> {
    return this.transfers.accept(user.id, id, body.code);
  }

  @Post(":id/decline")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Turn a transfer down (needs the sender's code)" })
  @ApiEnvelopeResponse(TRANSFER_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  decline(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: TransferDecisionDto,
  ): Promise<VehicleTransfer> {
    return this.transfers.decline(user.id, id, body.code);
  }

  @Post(":id/cancel")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Withdraw a transfer you offered" })
  @ApiEnvelopeResponse(TRANSFER_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  cancel(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<VehicleTransfer> {
    return this.transfers.cancel(user.id, id);
  }
}
