import { Module } from "@nestjs/common";

import { MaintenanceModule } from "@/modules/maintenance/maintenance.module";
import { VehiclesModule } from "@/modules/vehicles/vehicles.module";

import { DiagnosticScansService } from "./diagnostic-scans.service";
import { DiagnosticsController } from "./diagnostics.controller";

@Module({
  imports: [VehiclesModule, MaintenanceModule],
  controllers: [DiagnosticsController],
  providers: [DiagnosticScansService],
  // Backup and vehicle transfers carry the scans (diagnostics.md §5).
  exports: [DiagnosticScansService],
})
export class DiagnosticsModule {}
