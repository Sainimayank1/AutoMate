import type { FuelLocation } from "@automate/shared";
import { Controller, Get, Query } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";

import {
  ApiEnvelopeResponse,
  ApiErrorResponses,
} from "@/common/decorators/api-response.decorators";
import type { Paginated } from "@/common/pagination/paginated";
import type { AuthUser } from "@/modules/auth/auth.types";
import { CurrentUser } from "@/modules/auth/decorators/current-user.decorator";

import { FuelLocationQueryDto } from "./dto/fuel-entry.dto";
import { FUEL_LOCATION_SCHEMA } from "./fuel.constants";
import { FuelService } from "./fuel.service";

/** Where fill-ups happened, across the user's vehicles: the Fuel map. Never anyone else's. */
@ApiTags("fuel")
@ApiBearerAuth()
@Controller("fuel-locations")
export class FuelLocationsController {
  constructor(private readonly fuel: FuelService) {}

  @Get()
  @ApiOperation({
    summary: "Fill-ups with a recorded location, newest first, a page at a time",
  })
  @ApiEnvelopeResponse(FUEL_LOCATION_SCHEMA, { paginated: true })
  @ApiErrorResponses(400, 401, 404)
  list(
    @CurrentUser() user: AuthUser,
    @Query() query: FuelLocationQueryDto,
  ): Promise<Paginated<FuelLocation>> {
    return this.fuel.locations(user.id, query);
  }
}
