import { Global, Module } from "@nestjs/common";

import { RegionalService } from "./regional.service";

@Global()
@Module({
  providers: [RegionalService],
  exports: [RegionalService],
})
export class RegionalModule {}
