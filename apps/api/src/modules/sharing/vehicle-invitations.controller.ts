import type { VehicleInvitation } from "@automate/shared";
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
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";

import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from "@/common/decorators/api-response.decorators";
import type { Paginated } from "@/common/pagination/paginated";
import { CREDENTIALS_RATE_LIMIT } from "@/modules/auth/auth.constants";
import type { AuthUser } from "@/modules/auth/auth.types";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";

import { InvitationTokenDto, SharingListQueryDto } from "./dto/sharing.dto";
import { InvitationsService } from "./invitations.service";
import { INVITATION_SCHEMA } from "./sharing.schemas";

/** Answering an invitation (the invited account) and managing one (the vehicle's side). */
@ApiTags("vehicle sharing")
@ApiBearerAuth()
@Controller("vehicle-invitations")
export class VehicleInvitationsController {
  constructor(private readonly invitations: InvitationsService) {}

  @Get()
  @ApiOperation({ summary: "Invitations waiting for you" })
  @ApiEnvelopeResponse(INVITATION_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401)
  list(
    @CurrentUser() user: AuthUser,
    @Query() query: SharingListQueryDto,
  ): Promise<Paginated<VehicleInvitation>> {
    return this.invitations.mine(user.id, query);
  }

  @Post("lookup")
  @Throttle(CREDENTIALS_RATE_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "The invitation behind a link, for the account it was sent to" })
  @ApiEnvelopeResponse(INVITATION_SCHEMA)
  @ApiErrorResponses(400, 401, 403, 404, 429)
  lookup(
    @CurrentUser() user: AuthUser,
    @Body() body: InvitationTokenDto,
  ): Promise<VehicleInvitation> {
    return this.invitations.lookup(user.id, body.token);
  }

  @Post(":id/accept")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Join the vehicle with the role offered" })
  @ApiEnvelopeResponse(INVITATION_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  accept(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<VehicleInvitation> {
    return this.invitations.accept(user.id, id);
  }

  @Post(":id/reject")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Turn an invitation down" })
  @ApiEnvelopeResponse(INVITATION_SCHEMA)
  @ApiErrorResponses(400, 401, 404, 409)
  reject(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<VehicleInvitation> {
    return this.invitations.reject(user.id, id);
  }

  @Post(":id/revoke")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Withdraw an invitation you may manage" })
  @ApiEnvelopeResponse(INVITATION_SCHEMA)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  revoke(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<VehicleInvitation> {
    return this.invitations.revoke(user.id, id);
  }

  @Post(":id/resend")
  @Throttle(CREDENTIALS_RATE_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Send a fresh link; the earlier one stops working" })
  @ApiEnvelopeResponse(INVITATION_SCHEMA)
  @ApiErrorResponses(400, 401, 403, 404, 409, 429)
  resend(
    @CurrentUser() user: AuthUser,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<VehicleInvitation> {
    return this.invitations.resend(user.id, id);
  }
}
