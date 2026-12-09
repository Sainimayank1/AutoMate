import { Module } from "@nestjs/common";

import { ExpensesModule } from "@/modules/expenses/expenses.module";
import { GeocodingModule } from "@/modules/geocoding/geocoding.module";
import { VehiclesModule } from "@/modules/vehicles/vehicles.module";

import { FuelController } from "./fuel.controller";
import { FuelService } from "./fuel.service";
import { FuelLocationsController } from "./fuel-locations.controller";
import { FuelStationsController } from "./fuel-stations.controller";
import { FuelStationsService } from "./fuel-stations.service";

@Module({
  imports: [VehiclesModule, ExpensesModule, GeocodingModule],
  controllers: [FuelController, FuelLocationsController, FuelStationsController],
  providers: [FuelService, FuelStationsService],
  exports: [FuelService],
})
export class FuelModule {}
