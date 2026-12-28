import {
  approveAuthorizationSchema,
  authorizationRequestSchema,
  connectedAppListQuerySchema,
  createServiceCredentialSchema,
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
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { createZodDto } from "nestjs-zod";

import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from "@/common/decorators/api-response.decorators";
import { CREDENTIALS_RATE_LIMIT } from "@/modules/auth/auth.constants";
import type { AuthUser } from "@/modules/auth/auth.types";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";

import { McpOAuthService } from "./auth/mcp-oauth.service";
import { ConnectedAppsService } from "./connected-apps.service";
import { McpEnabledGuard } from "./mcp-enabled.guard";

class AuthorizationRequestDto extends createZodDto(authorizationRequestSchema) {}
class ApproveAuthorizationDto extends createZodDto(approveAuthorizationSchema) {}
class ConnectedAppListQueryDto extends createZodDto(connectedAppListQuerySchema) {}
class CreateServiceCredentialDto extends createZodDto(createServiceCredentialSchema) {}

const CONNECTED_APP_SCHEMA = {
  type: "object",
  example: {
    id: "3f0e5f0a-6b1c-4c3e-9d57-0d9d8a0f3b11",
    name: "Claude",
    kind: "APP",
    scopes: ["automate.vehicles.read", "automate.fuel.read"],
    createdAt: "2026-12-28T05:00:00.000Z",
    lastUsedAt: null,
    expiresAt: "2027-01-27T05:00:00.000Z",
  },
};

/** Settings → Connected apps, and the consent page. The signed-in web app only: MCP tokens don't work here. */
@ApiTags("connected apps")
@Controller("connected-apps")
export class ConnectedAppsController {
  constructor(
    private readonly apps: ConnectedAppsService,
    private readonly oauth: McpOAuthService,
  ) {}

  @Get()
  @ApiOperation({ summary: "Apps and service credentials with access to your account" })
  @ApiEnvelopeResponse(CONNECTED_APP_SCHEMA, { paginated: true })
  @ApiErrorResponses(401)
  list(@CurrentUser() user: AuthUser, @Query() query: ConnectedAppListQueryDto) {
    return this.apps.list(user.id, query);
  }

  @Get("config")
  @ApiOperation({ summary: "Whether apps can connect here, and the address to give them" })
  @ApiEnvelopeResponse({
    type: "object",
    example: { enabled: true, serverUrl: "https://automate.example.com/api/v1/mcp" },
  })
  @ApiErrorResponses(401)
  config() {
    return this.apps.settings();
  }

  @Post("authorizations/preview")
  @UseGuards(McpEnabledGuard)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "What an app asks for, for the consent page" })
  @ApiEnvelopeResponse({ type: "object" })
  @ApiErrorResponses(400, 401, 404)
  preview(@Body() body: AuthorizationRequestDto) {
    return this.oauth.preview(body);
  }

  @Post("authorizations")
  @UseGuards(McpEnabledGuard)
  @Throttle(CREDENTIALS_RATE_LIMIT)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Let the app in; answers where to send the browser" })
  @ApiEnvelopeResponse({ type: "object" })
  @ApiErrorResponses(400, 401, 404, 429)
  approve(@CurrentUser() user: AuthUser, @Body() body: ApproveAuthorizationDto) {
    return this.oauth.approve(user.id, body);
  }

  @Post("credentials")
  @UseGuards(McpEnabledGuard)
  @Throttle(CREDENTIALS_RATE_LIMIT)
  @ApiOperation({ summary: "Make a service credential (its secret is only in this answer)" })
  @ApiEnvelopeResponse(CONNECTED_APP_SCHEMA, { status: HttpStatus.CREATED })
  @ApiErrorResponses(400, 401, 404, 429)
  createCredential(@CurrentUser() user: AuthUser, @Body() body: CreateServiceCredentialDto) {
    return this.apps.createCredential(user.id, body);
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Remove access; its tokens stop working at once" })
  @ApiErrorResponses(400, 401, 404)
  disconnect(@CurrentUser() user: AuthUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.apps.disconnect(user.id, id);
  }
}
