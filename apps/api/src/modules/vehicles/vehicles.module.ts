import { Module } from "@nestjs/common";

import { VehicleAccessService } from "./access/vehicle-access.service";
import { VehicleActivityService } from "./access/vehicle-activity.service";
import { OdometerHistoryService } from "./odometer-history.service";
import { VehiclesController } from "./vehicles.controller";
import { VehiclesService } from "./vehicles.service";

@Module({
  controllers: [VehiclesController],
  providers: [
    VehiclesService,
    OdometerHistoryService,
    VehicleAccessService,
    VehicleActivityService,
  ],
  exports: [VehiclesService, OdometerHistoryService, VehicleAccessService, VehicleActivityService],
})
export class VehiclesModule {}
