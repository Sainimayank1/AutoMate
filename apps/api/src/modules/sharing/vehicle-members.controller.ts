import type {
  VehicleActivity,
  VehicleContributor,
  VehicleInvitation,
  VehicleMember,
} from "@automate/shared";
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
import { ApiBearerAuth, ApiNoContentResponse, ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";

import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from "@/common/decorators/api-response.decorators";
import type { Paginated } from "@/common/pagination/paginated";
import { CREDENTIALS_RATE_LIMIT } from "@/modules/auth/auth.constants";
import type { AuthUser } from "@/modules/auth/auth.types";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";
import { VehicleActivityService } from "@/modules/vehicles/access/vehicle-activity.service";

import { CreateInvitationDto, SharingListQueryDto, UpdateMemberDto } from "./dto/sharing.dto";
import { InvitationsService } from "./invitations.service";
import { MembersService } from "./members.service";
import {
  ACTIVITY_SCHEMA,
  CONTRIBUTOR_SCHEMA,
  INVITATION_SCHEMA,
  MEMBER_SCHEMA,
} from "./sharing.schemas";

/** Who a vehicle is shared with, and what they did. Each service checks the caller's role. */
@ApiTags("vehicle sharing")
@ApiBearerAuth()
@Controller("vehicles/:vehicleId")
export class VehicleMembersController {
  constructor(
    private readonly members: MembersService,
    private readonly invitations: InvitationsService,
    private readonly activity: VehicleActivityService,
  ) {}

  @Get("members")
  @ApiOperation({ summary: "The owner and everyone the vehicle is shared with" })
  @ApiEnvelopeResponse(MEMBER_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 403, 404)
  list(
    @CurrentUser() user: AuthUser,
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Query() query: SharingListQueryDto,
  ): Promise<Paginated<VehicleMember>> {
    return this.members.list(user.id, vehicleId, query);
  }

  @Patch("members/:userId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Change a member's role (only roles below your own)" })
  @ApiNoContentResponse({ description: "Changed" })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  setRole(
    @CurrentUser() user: AuthUser,
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("userId", ParseUUIDPipe) memberId: string,
    @Body() body: UpdateMemberDto,
  ): Promise<void> {
    return this.members.setRole(user.id, vehicleId, memberId, body.role);
  }

  @Delete("members/:userId")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Remove a member, or leave with your own id" })
  @ApiNoContentResponse({ description: "Removed" })
  @ApiErrorResponses(400, 401, 403, 404, 409)
  remove(
    @CurrentUser() user: AuthUser,
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Param("userId", ParseUUIDPipe) memberId: string,
  ): Promise<void> {
    return this.members.remove(user.id, vehicleId, memberId);
  }

  @Get("invitations")
  @ApiOperation({ summary: "Invitations waiting for an answer, expired ones included" })
  @ApiEnvelopeResponse(INVITATION_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 403, 404)
  listInvitations(
    @CurrentUser() user: AuthUser,
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Query() query: SharingListQueryDto,
  ): Promise<Paginated<VehicleInvitation>> {
    return this.invitations.ofVehicle(user.id, vehicleId, query);
  }

  @Post("invitations")
  @Throttle(CREDENTIALS_RATE_LIMIT)
  @ApiOperation({
    summary: "Invite an email address (the same answer whether it has an account or not)",
  })
  @ApiEnvelopeResponse(INVITATION_SCHEMA, { status: 201 })
  @ApiErrorResponses(400, 401, 403, 404, 409, 429)
  invite(
    @CurrentUser() user: AuthUser,
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Body() body: CreateInvitationDto,
  ): Promise<VehicleInvitation> {
    return this.invitations.create(user.id, vehicleId, body);
  }

  @Get("contributors")
  @ApiOperation({ summary: "Names for the records' createdById and updatedById" })
  @ApiEnvelopeResponse(CONTRIBUTOR_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 403, 404)
  contributors(
    @CurrentUser() user: AuthUser,
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Query() query: SharingListQueryDto,
  ): Promise<Paginated<VehicleContributor>> {
    return this.activity.contributors(user.id, vehicleId, query);
  }

  @Get("activity")
  @ApiOperation({ summary: "Who did what on the vehicle, newest first" })
  @ApiEnvelopeResponse(ACTIVITY_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 403, 404)
  history(
    @CurrentUser() user: AuthUser,
    @Param("vehicleId", ParseUUIDPipe) vehicleId: string,
    @Query() query: SharingListQueryDto,
  ): Promise<Paginated<VehicleActivity>> {
    return this.activity.list(user.id, vehicleId, query);
  }
}
