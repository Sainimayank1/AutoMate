import { Module } from "@nestjs/common";

import { GeocodingController } from "./geocoding.controller";
import { GeocodingService } from "./geocoding.service";
import { RoutingService } from "./routing.service";
import { StationSearchService } from "./station-search.service";

@Module({
  controllers: [GeocodingController],
  providers: [GeocodingService, RoutingService, StationSearchService],
  exports: [GeocodingService, RoutingService, StationSearchService],
})
export class GeocodingModule {}
