import { Module } from "@nestjs/common";

import { VehiclesModule } from "@/modules/vehicles/vehicles.module";

import { SearchController } from "./search.controller";
import { SearchService } from "./search.service";

@Module({
  imports: [VehiclesModule],
  controllers: [SearchController],
  providers: [SearchService],
})
export class SearchModule {}
