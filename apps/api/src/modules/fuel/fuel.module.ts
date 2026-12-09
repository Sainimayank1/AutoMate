import { Module } from "@nestjs/common";

import { ExpensesModule } from "@/modules/expenses/expenses.module";
import { VehiclesModule } from "@/modules/vehicles/vehicles.module";

import { FuelController } from "./fuel.controller";
import { FuelService } from "./fuel.service";
import { FuelLocationsController } from "./fuel-locations.controller";

@Module({
  imports: [VehiclesModule, ExpensesModule],
  controllers: [FuelController, FuelLocationsController],
  providers: [FuelService],
  exports: [FuelService],
})
export class FuelModule {}
