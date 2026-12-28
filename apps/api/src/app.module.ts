import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { LoggerModule } from "nestjs-pino";
import { ZodValidationPipe } from "nestjs-zod";

import { DEFAULT_RATE_LIMIT } from "./common/constants/http.constants";
import { ROUTING_THROTTLER } from "./common/decorators/uses-routing.decorator";
import { AllExceptionsFilter } from "./common/filters/all-exceptions.filter";
import { ResponseEnvelopeInterceptor } from "./common/interceptors/response-envelope.interceptor";
import { ClientVersionGuard } from "./common/sync/client-version.guard";
import { type Env, validateEnv } from "./config/env.validation";
import { loggerConfig } from "./config/logger.config";
import { DatabaseModule } from "./database/database.module";
import { EmailModule } from "./email/email.module";
import { HealthModule } from "./health/health.module";
import { AnalyticsModule } from "./modules/analytics/analytics.module";
import { AssistantModule } from "./modules/assistant/assistant.module";
import { AttachmentsModule } from "./modules/attachments/attachments.module";
import { AuthModule } from "./modules/auth/auth.module";
import { JwtAuthGuard } from "./modules/auth/guards/jwt-auth.guard";
import { BackupModule } from "./modules/backup/backup.module";
import { CalendarModule } from "./modules/calendar/calendar.module";
import { DashboardModule } from "./modules/dashboard/dashboard.module";
import { DiagnosticsModule } from "./modules/diagnostics/diagnostics.module";
import { DocumentsModule } from "./modules/documents/documents.module";
import { ExpensesModule } from "./modules/expenses/expenses.module";
import { FuelModule } from "./modules/fuel/fuel.module";
import { STATION_SEARCH_THROTTLER } from "./modules/fuel/station-search.throttler";
import { GeocodingModule } from "./modules/geocoding/geocoding.module";
import { MaintenanceModule } from "./modules/maintenance/maintenance.module";
import { McpModule } from "./modules/mcp/mcp.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { SearchModule } from "./modules/search/search.module";
import { SettingsModule } from "./modules/settings/settings.module";
import { SharingModule } from "./modules/sharing/sharing.module";
import { TransfersModule } from "./modules/transfers/transfers.module";
import { TripsModule } from "./modules/trips/trips.module";
import { UsersModule } from "./modules/users/users.module";
import { VehicleAccessGuard } from "./modules/vehicles/access/vehicle-access.guard";
import { VehicleActivityInterceptor } from "./modules/vehicles/access/vehicle-activity.interceptor";
import { VehiclesModule } from "./modules/vehicles/vehicles.module";
import { RegionalModule } from "./regional/regional.module";
import { StorageModule } from "./storage/storage.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        loggerConfig({
          NODE_ENV: config.get("NODE_ENV", { infer: true }),
          LOG_LEVEL: config.get("LOG_LEVEL", { infer: true }),
        }),
    }),
    // shortcut: in-memory rate-limit counters are per instance; move to Redis storage when running >1 instance.
    ThrottlerModule.forRoot([DEFAULT_RATE_LIMIT, ROUTING_THROTTLER, STATION_SEARCH_THROTTLER]),
    DatabaseModule,
    RegionalModule,
    AuthModule,
    UsersModule,
    VehiclesModule,
    FuelModule,
    ExpensesModule,
    MaintenanceModule,
    TripsModule,
    DiagnosticsModule,
    DocumentsModule,
    AnalyticsModule,
    AssistantModule,
    BackupModule,
    SharingModule,
    TransfersModule,
    NotificationsModule,
    CalendarModule,
    AttachmentsModule,
    SearchModule,
    SettingsModule,
    StorageModule,
    EmailModule,
    DashboardModule,
    GeocodingModule,
    HealthModule,
    McpModule,
    // Product modules (vehicles, fuel, expenses, ...) are added here as they are built.
  ],
  providers: [
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
    { provide: APP_INTERCEPTOR, useClass: VehicleActivityInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // Order matters: an outdated web build is told to reload before anything else answers it;
    // then rate-limit, so unauthenticated floods are rejected cheaply.
    { provide: APP_GUARD, useClass: ClientVersionGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    // Then what the user may do on the vehicle the request is about.
    { provide: APP_GUARD, useClass: VehicleAccessGuard },
  ],
})
export class AppModule {}
