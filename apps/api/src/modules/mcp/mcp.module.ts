import { Module } from "@nestjs/common";

import { AuthModule } from "@/modules/auth/auth.module";
import { VehicleAccessGuard } from "@/modules/vehicles/access/vehicle-access.guard";
import { VehicleActivityInterceptor } from "@/modules/vehicles/access/vehicle-activity.interceptor";
import { VehiclesModule } from "@/modules/vehicles/vehicles.module";

import { McpAuthGuard } from "./auth/mcp-auth.guard";
import { McpOAuthService } from "./auth/mcp-oauth.service";
import { McpTokenService } from "./auth/mcp-token.service";
import { OAuthController, OAuthMetadataController } from "./auth/oauth.controller";
import { McpClientService } from "./client/mcp-client.service";
import { ConnectedAppsController } from "./connected-apps.controller";
import { ConnectedAppsService } from "./connected-apps.service";
import { McpController } from "./mcp.controller";
import { McpEnabledGuard } from "./mcp-enabled.guard";
import { McpExecutor } from "./server/mcp-executor";
import { McpServerFactory } from "./server/mcp-server.factory";
import { McpToolRegistry } from "./server/mcp-tool.registry";
import { RouteCaller } from "./server/route-caller";

/**
 * AutoMate for AI clients and automations, over the Model Context Protocol (docs/mcp/overview.md).
 * An interface only: tools run the REST routes' own handlers behind the routes' own access rules.
 */
@Module({
  imports: [AuthModule, VehiclesModule],
  controllers: [McpController, OAuthMetadataController, OAuthController, ConnectedAppsController],
  providers: [
    McpEnabledGuard,
    McpAuthGuard,
    McpTokenService,
    McpOAuthService,
    ConnectedAppsService,
    McpToolRegistry,
    McpExecutor,
    McpServerFactory,
    McpClientService,
    RouteCaller,
    VehicleAccessGuard,
    VehicleActivityInterceptor,
  ],
  exports: [McpClientService],
})
export class McpModule {}
